import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';

import { apiRequest } from '@/lib/api';
import { secureMobileMediaReady } from '@/lib/mobile-release-capabilities';

type ResourceType = 'image' | 'video';
type SignatureResponse = {
  success: true;
  mediaId:string;
  moderation:string;
  uploadPolicyVersion:4;
  type:"authenticated";
  signature: string;
  timestamp: number;
  folder: string;
  publicId: string;
  cloudName: string;
  apiKey: string;
  resourceType: ResourceType;
  allowedFormats: string;
  overwrite: boolean;
  unique_filename: boolean;
  use_filename: boolean;
};

type CloudinaryResponse = {
  secure_url?: string;
  error?: { message?: string };
};

type UploadOptions = {
  aspect: [number, number];
};

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

async function assertSecureMediaReady() {
  // Before requesting a selected photo or video, check the exact backend
  // contract. Never ask an older server for a legacy signed upload.
  const capability = await apiRequest<unknown>('/api/mobile/release-capabilities', {cache:'no-store'}).catch(() => null);
  if (!secureMobileMediaReady(capability)) {
    throw new Error('Secure media uploads are not available yet. Please try again later.');
  }
}

async function uploadAsset(
  sessionToken: string,
  asset: ImagePicker.ImagePickerAsset,
  resourceType: ResourceType,
) {
  const maxSize = resourceType === 'video' ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;
  if (asset.fileSize && asset.fileSize > maxSize) {
    throw new Error(resourceType === 'video' ? 'Choose a video smaller than 100 MB.' : 'Choose an image smaller than 10 MB.');
  }

  const signature = await apiRequest<SignatureResponse>(
    '/api/mobile/promoter/upload/signature',
    { method: 'POST', body: JSON.stringify({ resourceType, uploadPolicyVersion: 4 }) },
    sessionToken,
  );

  if (signature.uploadPolicyVersion !== 4 || signature.type !== 'authenticated' || signature.resourceType !== resourceType || signature.moderation !== (resourceType === 'video' ? 'perception_point|aws_rek_video' : 'perception_point|aws_rek')) {
    throw new Error('Automated media safety is unavailable. Please try again later.');
  }

  const formData = new FormData();

  // Expo's fetch implementation only supports Blob/File multipart parts. A
  // React Native `{ uri, name, type }` descriptor is valid for the legacy
  // fetch implementation, but throws "Unsupported FormDataPart implementation"
  // once Expo's fetch runtime handles the request.
  const file = new File(asset.uri);
  formData.append('file', file);
  formData.append('type', signature.type);
  formData.append('api_key', String(signature.apiKey));
  formData.append('timestamp', String(signature.timestamp));
  formData.append('signature', String(signature.signature));
  formData.append('folder', String(signature.folder));
  formData.append('public_id', String(signature.publicId));
  formData.append('allowed_formats', signature.allowedFormats);
  formData.append('moderation', signature.moderation);
  formData.append('overwrite', String(signature.overwrite));
  formData.append('unique_filename', String(signature.unique_filename));
  formData.append('use_filename', String(signature.use_filename));

  const response = await expoFetch(
    `https://api.cloudinary.com/v1_1/${signature.cloudName}/${resourceType}/upload`,
    { method: 'POST', body: formData },
  );
  const data = (await response.json()) as CloudinaryResponse;

  if (!response.ok || !data.secure_url) {
    throw new Error(data.error?.message || `Unable to upload the selected ${resourceType}.`);
  }

  const verified=await apiRequest<{url:string;status:"QUARANTINED"|"APPROVED"}>(
    '/api/mobile/promoter/upload/complete',
    {method:'POST',body:JSON.stringify({mediaId:signature.mediaId})},sessionToken,
  );
  return {
    url: verified.url,
    localUri: asset.uri,
    width: asset.width,
    height: asset.height,
    type: resourceType === 'video' ? ('VIDEO' as const) : ('IMAGE' as const),
  };
}

async function pickAndUploadImage(sessionToken: string, options: UploadOptions) {
  await assertSecureMediaReady();
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: options.aspect,
    quality: 0.9,
    exif: false,
    base64: false,
  });

  if (result.canceled || !result.assets?.[0]) return null;
  return uploadAsset(sessionToken, result.assets[0], 'image');
}

export function pickAndUploadEventImage(sessionToken: string) {
  return pickAndUploadImage(sessionToken, {
    aspect: [16, 9],
  });
}

export function pickAndUploadHeadlinerImage(sessionToken: string) {
  return pickAndUploadImage(sessionToken, {
    aspect: [1, 1],
  });
}

export function pickAndUploadBusinessLogo(sessionToken: string) {
  return pickAndUploadImage(sessionToken, {
    aspect: [1, 1],
  });
}

export async function pickAndUploadEventMedia(sessionToken: string) {
  await assertSecureMediaReady();
  // Use the selected-asset system picker. A non-passthrough iOS video
  // export avoids requesting broad library permission for original video files.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsEditing: false, quality: 0.9, exif: false, base64: false,
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const resourceType: ResourceType = asset.type === 'video' ? 'video' : 'image';
  return uploadAsset(sessionToken, asset, resourceType);
}
