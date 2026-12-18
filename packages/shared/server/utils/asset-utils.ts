import { type Asset } from '#layers/BaseDB/db/schema';
import { assetService } from '#layers/BaseShared/server/services/asset.service';
import { assetBlobKey, useAssetBlobStore } from '#layers/BaseShared/server/services/asset-blob-store';

export const createAssetFromBuffer = async (
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  userId: string,
  businessId?: string,
  metadata?: Record<string, any>
): Promise<{ success: boolean; data?: Asset; error?: string }> => {
  const result = await assetService.createFromBuffer(userId, {
    buffer,
    originalName,
    mimeType,
    businessId,
    metadata,
  });
  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true, data: result.data };
}

/**
 * A stored asset reference is data, not a path. Constrain every segment to a
 * bare filename / bare id (and reject `.` / `..`) so a crafted `url`,
 * `metadata.storedPath` or `userId` can never escape the asset folder.
 */
const SAFE_PATH_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;
const SERVE_URL_PREFIX = '/api/v1/assets/serve/';

function storedPathFromMetadata(metadata: Asset['metadata']): string | null {
  if (typeof metadata !== 'string') return null;
  try {
    const parsed = JSON.parse(metadata) as { storedPath?: unknown } | null;
    return typeof parsed?.storedPath === 'string' ? parsed.storedPath : null;
  } catch {
    // malformed metadata falls back to the URL filename
    return null;
  }
}

function urlPathname(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

function filenameFromUrl(url: string): string {
  const path = urlPathname(url).split('?')[0]?.replace(SERVE_URL_PREFIX, '') ?? '';
  const segment = path.split('/').filter(Boolean).pop() ?? '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The filename every driver agrees is inside `userFiles/<userId>/`. */
export const assetStoredFilename = (asset: Pick<Asset, 'url' | 'metadata'>): string => {
  const filename = storedPathFromMetadata(asset.metadata) ?? filenameFromUrl(asset.url);
  if (!filename || !SAFE_PATH_SEGMENT.test(filename)) {
    throw new Error('Refusing to access an asset outside the asset folder');
  }
  return filename;
};

function assertSafeUserId(userId: string): void {
  if (!SAFE_PATH_SEGMENT.test(userId)) {
    throw new Error('Refusing to access an asset outside the asset folder');
  }
}

type StoredAssetRef = Pick<Asset, 'userId' | 'url' | 'metadata'>;

function assetBlob(asset: StoredAssetRef): string {
  assertSafeUserId(asset.userId);
  return assetBlobKey(asset.userId, assetStoredFilename(asset));
}

/** Read bytes through the configured driver (local mount by default, or S3-compatible). */
export const readAssetBlob = async (asset: StoredAssetRef): Promise<Buffer> => {
  return useAssetBlobStore().get(assetBlob(asset));
};

export const deleteAssetBlob = async (asset: StoredAssetRef): Promise<void> => {
  await useAssetBlobStore().delete(assetBlob(asset));
};
