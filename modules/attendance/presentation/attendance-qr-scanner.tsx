"use client";

import React, { useEffect, useRef, useState } from "react";
import { parseAttendanceQrPayload } from "@/modules/attendance/application/ports";

interface Props {
  readonly onScan: (payload: { readonly sessionReference: string; readonly token: string }) => void;
  readonly disabled?: boolean;
}

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera access was denied. Allow camera access in your browser settings or use the manual check-in form.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found. Use the manual check-in form instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "The camera is unavailable or already in use. Close other camera apps or use the manual form.";
  }
  return "Could not start the camera. Check browser camera support and permissions, or use the manual form.";
}

export function AttendanceQrScanner({ onScan, disabled = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannedRef = useRef(false);
  const onScanRef = useRef(onScan);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Camera is off.");
  const [error, setError] = useState<string | null>(null);

  onScanRef.current = onScan;

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let controls: { stop: () => void } | null = null;
    const stopVideoTracks = () => {
      const stream = videoRef.current?.srcObject;
      if (typeof MediaStream !== "undefined" && stream instanceof MediaStream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser does not support camera access. Use the manual check-in form.");
        setStatus("Camera unavailable.");
        setActive(false);
        return;
      }

      setError(null);
      setStatus("Requesting camera access…");
      try {
        const videoElement = videoRef.current;
        if (!videoElement) {
          throw new Error("Attendance scanner video preview is unavailable.");
        }
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        const nextControls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: "environment" } } },
          videoElement,
          (result) => {
            if (!result || scannedRef.current) return;
            const parsed = parseAttendanceQrPayload(result.getText(), window.location.origin);
            if (!parsed.ok) {
              setError(parsed.message);
              return;
            }
            scannedRef.current = true;
            setStatus("QR code read. Submitting check-in…");
            setActive(false);
            onScanRef.current(parsed.value);
          },
        );
        controls = nextControls;
        if (disposed) {
          nextControls.stop();
          stopVideoTracks();
          return;
        }
        setStatus("Point the camera at the session QR code.");
      } catch (startError) {
        if (!disposed) {
          setError(cameraErrorMessage(startError));
          setStatus("Camera unavailable.");
          setActive(false);
        }
        stopVideoTracks();
      }
    };

    void startCamera();
    return () => {
      disposed = true;
      controls?.stop();
      stopVideoTracks();
    };
  }, [active]);

  function startScanning() {
    if (disabled) return;
    scannedRef.current = false;
    setError(null);
    setActive(true);
  }

  function stopScanning() {
    setActive(false);
    setStatus("Camera is off.");
  }

  return (
    <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-emerald-950">Scan a session QR code</h3>
          <p className="mt-1 text-sm text-emerald-900">
            Camera access starts only when you choose to scan. Your check-in is verified by the
            server.
          </p>
        </div>
        {active ? (
          <button
            type="button"
            onClick={stopScanning}
            className="min-h-10 rounded-lg border border-emerald-800 px-4 py-2 text-sm font-semibold text-emerald-950"
          >
            Stop camera
          </button>
        ) : (
          <button
            type="button"
            onClick={startScanning}
            disabled={disabled}
            className="min-h-10 rounded-lg bg-emerald-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            Start camera
          </button>
        )}
      </div>
      {active && (
        <video
          ref={videoRef}
          className="mt-4 max-h-80 w-full rounded-lg bg-slate-950 object-contain"
          muted
          playsInline
          aria-label="Camera preview for attendance QR scanning"
        />
      )}
      <p className="mt-3 text-sm text-slate-700" role="status" aria-live="polite">
        {status}
      </p>
      {error && (
        <p className="mt-2 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
