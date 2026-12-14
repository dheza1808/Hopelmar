const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

interface CloudinaryUploadResponse {
  secure_url?: string;
  error?: {
    message?: string;
  };
}

export async function uploadFileToCloudinary(file: File, folder?: string): Promise<string> {
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('Ukuran file melebihi batas maksimal 5 MB.');
  }
  if (!ALLOWED_FILE_TYPES.includes(file.type)) {
    throw new Error('Format file harus PDF, JPG, PNG, atau WEBP.');
  }

  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
  if (!cloudName || !uploadPreset) {
    throw new Error('Konfigurasi Cloudinary belum lengkap.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', uploadPreset);
  if (folder) formData.append('folder', folder);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
    method: 'POST',
    body: formData,
  });
  const data = await response.json() as CloudinaryUploadResponse;
  if (!response.ok) {
    throw new Error(data.error?.message || `Upload ke Cloudinary gagal (${response.status}).`);
  }
  if (!data.secure_url) {
    throw new Error('Cloudinary tidak mengembalikan URL dokumen.');
  }

  return data.secure_url;
}
