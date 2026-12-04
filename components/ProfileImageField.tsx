"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export type ImageDraft = File | null | undefined;
type Source = { image: HTMLImageElement; url: string };
export function ProfileImageField({
  banner = false,
  path,
  value,
  onChange,
}: {
  banner?: boolean;
  path: string | null;
  value: ImageDraft;
  onChange: (value: ImageDraft) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [preview, setPreview] = useState("");
  const [x, setX] = useState(50),
    [y, setY] = useState(50),
    [zoom, setZoom] = useState(1);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const label = banner ? "banner" : "profile photo";
  const src =
    value === undefined && path
      ? "/api/profile-image?path=" + encodeURIComponent(path)
      : value
        ? preview
        : "";
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(() => {
    if (!source) return;
    dialog.current?.showModal();
    return () => {
      if (source.url.startsWith("blob:")) URL.revokeObjectURL(source.url);
    };
  }, [source]);
  useEffect(() => {
    const target = canvas.current;
    if (!source || !target) return;
    const img = source.image;
    const scale =
      Math.max(target.width / img.width, target.height / img.height) * zoom;
    const width = target.width / scale,
      height = target.height / scale;
    const ctx = target.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(
      img,
      ((img.width - width) * x) / 100,
      ((img.height - height) * y) / 100,
      width,
      height,
      0,
      0,
      target.width,
      target.height,
    );
  }, [source, x, y, zoom]);
  async function crop(file?: File) {
    setError("");
    if (
      file &&
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ) {
      setError("Choose a JPEG, PNG or WebP image.");
      return;
    }
    const url = file ? URL.createObjectURL(file) : src;
    if (!url) return;
    setBusy(true);
    try {
      const img = new window.Image();
      img.src = url;
      await img.decode();
      setX(50);
      setY(50);
      setZoom(1);
      setSource({ image: img, url: file ? url : "" });
    } catch {
      if (file) URL.revokeObjectURL(url);
      setError("This image could not be opened.");
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    setBusy(true);
    canvas.current!.toBlob(
      (blob) => {
        setBusy(false);
        if (!blob || blob.size > 2097152) {
          setError("Choose a smaller image.");
          return;
        }
        setPreview(URL.createObjectURL(blob));
        onChange(
          new File([blob], banner ? "banner.jpg" : "avatar.jpg", {
            type: "image/jpeg",
          }),
        );
        setSource(null);
      },
      "image/jpeg",
      0.88,
    );
  }
  return (
    <div
      className={"photo-field " + (banner ? "banner-field" : "avatar-field")}
    >
      {src && <Image fill unoptimized src={src} alt={label} />}
      <button
        className="photo-camera"
        type="button"
        aria-label={"Choose " + label}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <Icon name="camera" />
      </button>
      <input
        ref={input}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void crop(file);
        }}
      />
      {src && (
        <div className="photo-options">
          <button type="button" disabled={busy} onClick={() => void crop()}>
            Crop {label}
          </button>
          <button type="button" disabled={busy} onClick={() => onChange(null)}>
            Remove {label}
          </button>
        </div>
      )}
      {error && (
        <span className="photo-error" role="alert">
          {error}
        </span>
      )}
      {source && (
        <dialog
          ref={dialog}
          className="profile-dialog crop-dialog"
          aria-label={"Crop " + label}
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setSource(null);
          }}
        >
          <h2>Crop {label}</h2>
          <canvas
            ref={canvas}
            className={banner ? "" : "round-crop"}
            width={banner ? 1500 : 400}
            height={banner ? 500 : 400}
          />
          <label>
            Zoom
            <input
              type="range"
              min="1"
              max="3"
              step=".01"
              value={zoom}
              onChange={(e) => setZoom(+e.target.value)}
            />
          </label>
          <label>
            Horizontal position
            <input
              type="range"
              value={x}
              onChange={(e) => setX(+e.target.value)}
            />
          </label>
          <label>
            Vertical position
            <input
              type="range"
              value={y}
              onChange={(e) => setY(+e.target.value)}
            />
          </label>
          <div className="profile-buttons">
            <button
              type="button"
              className="quiet"
              onClick={() => setSource(null)}
            >
              Cancel crop
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={apply}
            >
              Apply crop
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
