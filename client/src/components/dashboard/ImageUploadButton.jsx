import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import ProductImageApi from "@/apis/productImageApi";

// File picker for a catalog image (product image, brand logo), next to the paste-a-URL input. Uploads at once and
// hands the public URL to onUploaded. The server checks type and size and converts to WebP, so its message is shown as is.
const ImageUploadButton = ({ onUploaded, className = "" }) => {
  const input = useRef(null);
  const [progress, setProgress] = useState(null); // null = idle, 0-100 while uploading
  const [error, setError] = useState("");

  const upload = async (file) => {
    setError("");
    setProgress(0);
    try {
      onUploaded(await ProductImageApi.uploadFile(file, setProgress));
    } catch (err) {
      setError(err.response?.data?.message || "Upload failed");
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className={className}>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // picking the same file again still fires onChange
          if (file) upload(file);
        }}
      />
      <button
        type="button"
        disabled={progress !== null}
        onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-60"
      >
        <Upload className="h-3.5 w-3.5" />
        {progress === null ? "Upload file" : `Uploading ${progress}%`}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
};

export default ImageUploadButton;
