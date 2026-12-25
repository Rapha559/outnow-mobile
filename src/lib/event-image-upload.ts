import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';

import { API_BASE, apiRequest } from '@/lib/api';
import { secureMobileMediaReady } from '@/lib/mobile-release-capabilities';

type ResourceType = 'image' | 'video';
type SignatureResponse = {
  success: true;
  mediaId: string;
  moderation: string;
  uploadPolicyVersion: 4;
  type: 'authenticated';
  signature: string;
  timestamp: number;
  folder: string;
  publicId: string;
  cloudName: string;
  apiKey: string;
  resourceType: ResourceType;
  allowedFormats: string;
  overwrite: false;
  unique_filename: true;
  use_filename: false;
};

type CompletionResponse = { url: string; status: 'QUARANTINED' | 'APPROVED' };

type UploadOptions = {
  aspect: [number, number];
};

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

const productionCloud = 'dxpixydp';
const mediaIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const policy = {
  image: { formats: 'jpg,jpeg,png,webp', moderation: 'perception_point|aws_rek' },
  video: { formats: 'mp4,webm,mov', moderation: 'perception_point|aws_rek_video' },
} as const;

// Check the entire v4 intent before opening the selected file. Only the
// provider and backend can verify the signature and the stored asset.
function isUploadIntent(value: unknown, resource: ResourceType): value is SignatureResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const intent = value as Partial<SignatureResponse>;
  return intent.success === true && intent.uploadPolicyVersion === 4 &&
    intent.cloudName === productionCloud && intent.folder === 'eventix/quarantine' &&
    intent.type === 'authenticated' && intent.resourceType === resource &&
    typeof intent.mediaId === 'string' && mediaIdPattern.test(intent.mediaId) &&
    intent.publicId === intent.mediaId && intent.allowedFormats === policy[resource].formats &&
    intent.moderation === policy[resource].moderation && intent.overwrite === false &&
    intent.unique_filename === true && intent.use_filename === false &&
    typeof intent.timestamp === 'number' && Number.isSafeInteger(intent.timestamp) && intent.timestamp > 0 &&
    typeof intent.apiKey === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(intent.apiKey) &&
    typeof intent.signature === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(intent.signature);
}

function isMatchingCompletion(value: unknown, intent: SignatureResponse): value is CompletionResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const completed = value as Partial<CompletionResponse>;
  return (completed.status === 'QUARANTINED' || completed.status === 'APPROVED') &&
    completed.url === `${API_BASE}/api/moderation/media/${intent.resourceType}/upload/${intent.mediaId}`;
}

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

  const signature = await apiRequest<unknown>(
    '/api/mobile/promoter/upload/signature',
    { method: 'POST', body: JSON.stringify({ resourceType, uploadPolicyVersion: 4 }) },
    sessionToken,
  );

  if (!isUploadIntent(signature, resourceType)) {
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
    `https://api.cloudinary.com/v1_1/${productionCloud}/${resourceType}/upload`,
    { method: 'POST', body: formData },
  );
  // Provider errors can echo signed request fields. Never display them or
  // use the provider URL as a substitute for the backend's completion.
  const data = await response.json().catch(() => null) as { secure_url?: unknown } | null;
  if (!response.ok || typeof data?.secure_url !== 'string' || !data.secure_url.startsWith('https://')) {
    throw new Error(`Unable to upload the selected ${resourceType}.`);
  }

  const verified = await apiRequest<unknown>(
    '/api/mobile/promoter/upload/complete',
    { method: 'POST', body: JSON.stringify({ mediaId: signature.mediaId }) },
    sessionToken,
  );
  if (!isMatchingCompletion(verified, signature)) {
    throw new Error('Unable to verify the private upload. Please try again later.');
  }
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

export async function pickAndUploadEventMedia(sessionToken: string, only?: 'IMAGE' | 'VIDEO') {
  await assertSecureMediaReady();
  // Use the selected-asset system picker. A non-passthrough iOS video
  // export avoids requesting broad library permission for original video files.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: only === 'IMAGE' ? ['images'] : only === 'VIDEO' ? ['videos'] : ['images', 'videos'],
    allowsEditing: false, quality: 0.9, exif: false, base64: false,
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  // Confirm the native result before issuing a new intent. A replacement must
  // be the right kind even when the platform returns an unexpected asset.
  if (only === 'IMAGE' && asset.type !== 'image') throw new Error('Choose a photo for this gallery item.');
  if (only === 'VIDEO' && asset.type !== 'video') throw new Error('Choose a video for this gallery item.');
  if (asset.type !== 'image' && asset.type !== 'video') throw new Error('Choose a supported photo or video.');
  return uploadAsset(sessionToken, asset, asset.type);
}
