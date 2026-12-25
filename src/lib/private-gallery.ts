export type MediaItem = {
  id?: string;
  url: string;
  type: 'IMAGE' | 'VIDEO';
  needsUpload?: boolean;
  unsaved?: boolean;
};
export type GalleryLimits = { maxMedia: number; maxVideos: number };
export type MediaGuidance = {
  status: 'REUPLOAD_REQUIRED' | 'REVIEW_REQUIRED';
  coverNeedsUpload: boolean;
  galleryIndexes: number[];
  message: string;
};

// Attach guidance once, while the order still matches the server snapshot.
export function savedGallery(media: MediaItem[], guidance?: MediaGuidance | null): MediaItem[] {
  return media.map(({ id, url, type }, index) => ({
    id, url, type,
    needsUpload: guidance?.status === 'REUPLOAD_REQUIRED' &&
      (guidance.galleryIndexes.includes(index) || (id === 'legacy-cover' && guidance.coverNeedsUpload)),
  }));
}

export function galleryState(media: MediaItem[], limits: GalleryLimits, guidance?: MediaGuidance | null) {
  const videoCount = media.filter(item => item.type === 'VIDEO').length;
  const coverIndex = media.findIndex(item => item.type === 'IMAGE');
  const remaining = media.filter(item => item.needsUpload).length;
  const requiresPhoto = media.length > 0 || guidance?.status === 'REUPLOAD_REQUIRED';
  const problem = remaining ? 'Replace the marked files before saving.' :
    requiresPhoto && coverIndex < 0 ? 'Add a photo for the event cover.' :
    media.length > limits.maxMedia || videoCount > limits.maxVideos ? 'Check your gallery limits before saving.' : '';
  return { coverIndex, videoCount, remaining, problem };
}

export function stageUpload(media: MediaItem[], upload: MediaItem, limits: GalleryLimits, index?: number) {
  if (index !== undefined && (!media[index]?.needsUpload || media[index].type !== upload.type)) {
    throw new Error('Choose a replacement of the same media type.');
  }
  const next = media.slice();
  next[index ?? media.length] = { url: upload.url, type: upload.type, unsaved: true };
  if (next.length > limits.maxMedia || next.filter(item => item.type === 'VIDEO').length > limits.maxVideos) {
    throw new Error('This upload would exceed the gallery limits.');
  }
  return next;
}

// The browser receives only the trusted editor address. Website sign-in is separate.
export function organiserEditorUrl(eventId: string | undefined) {
  if (!eventId || !eventId.trim() || eventId === '.' || eventId === '..' || /[\\/]/.test(eventId)) return null;
  return 'https://www.outnowtickets.com/promoter/events/' + encodeURIComponent(eventId) + '/edit';
}
