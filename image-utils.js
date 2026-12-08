export const MAX_SOURCE_IMAGE_SIZE = 50 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 4096;

function createImageError(code, message) {
  const error = new Error(message);
  error.code = `image-conversion/${code}`;
  return error;
}

async function decodeImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      throw createImageError(
        "unsupported",
        "Bu fotoğraf biçimi tarayıcıda açılamadı. JPG, PNG veya WebP biçiminde bir fotoğraf seç.",
      );
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return image;
  } catch {
    throw createImageError(
      "unsupported",
      "Bu fotoğraf biçimi tarayıcıda açılamadı. JPG, PNG veya WebP biçiminde bir fotoğraf seç.",
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || blob.type !== "image/jpeg") {
        reject(createImageError("encoding-failed", "Fotoğraf JPEG biçimine dönüştürülemedi."));
        return;
      }
      resolve(blob);
    }, "image/jpeg", quality);
  });
}

export async function convertImageToJpeg(file, maxSizeBytes) {
  const isImageFile = file.type.startsWith("image/")
    || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(file.name);
  if (!isImageFile || file.type === "image/svg+xml") {
    throw createImageError(
      "unsupported",
      "JPG, PNG veya WebP biçiminde bir fotoğraf seç.",
    );
  }
  if (file.size > MAX_SOURCE_IMAGE_SIZE) {
    throw createImageError("source-too-large", "Seçilen fotoğraf 50 MB sınırını aşıyor.");
  }

  const source = await decodeImage(file);
  try {
    const sourceWidth = source.width || source.naturalWidth;
    const sourceHeight = source.height || source.naturalHeight;
    if (!sourceWidth || !sourceHeight) {
      throw createImageError("invalid-image", "Seçilen fotoğraf okunamadı.");
    }

    const initialScale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(sourceWidth, sourceHeight));
    let width = Math.max(1, Math.round(sourceWidth * initialScale));
    let height = Math.max(1, Math.round(sourceHeight * initialScale));
    let quality = 0.88;

    for (let attempt = 0; attempt < 32; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        throw createImageError("encoding-failed", "Fotoğraf dönüştürme alanı açılamadı.");
      }

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(source, 0, 0, width, height);
      const blob = await canvasToJpeg(canvas, quality);
      if (blob.size <= maxSizeBytes) {
        const baseName = file.name.replace(/\.[^.]+$/, "") || "paylasim";
        return new File([blob], `${baseName}.jpg`, {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
      }

      if (quality > 0.5) {
        quality = Math.max(0.5, quality - 0.1);
        continue;
      }

      const scale = Math.min(0.85, Math.max(0.5, Math.sqrt(maxSizeBytes / blob.size) * 0.9));
      const resizedWidth = Math.floor(width * scale);
      const resizedHeight = Math.floor(height * scale);
      if (Math.max(resizedWidth, resizedHeight) < 320) {
        break;
      }
      width = Math.max(1, resizedWidth);
      height = Math.max(1, resizedHeight);
      quality = 0.85;
    }

    throw createImageError(
      "output-too-large",
      "Fotoğraf istenen boyuta küçültülemedi. Daha küçük bir fotoğraf seç.",
    );
  } finally {
    if (typeof source.close === "function") {
      source.close();
    }
  }
}
