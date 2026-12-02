"use client";

import { useEffect, useRef, useState } from "react";

interface SignaturePadProps {
  value: string;
  onChange: (val: string) => void;
  label?: string;
  placeholder?: string;
}

export function SignaturePad({
  value,
  onChange,
  label = "Signature (Type name or draw)",
  placeholder = "Type full name or draw below",
}: SignaturePadProps) {
  const isDataUrl = value.startsWith("data:image/png;base64,");
  const [mode, setMode] = useState<"type" | "draw">(isDataUrl ? "draw" : "type");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (mode === "draw" && canvasRef.current && isDataUrl) {
      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvasRef.current!.width, canvasRef.current!.height);
        ctx.drawImage(img, 0, 0);
      };
      img.src = value;
    }
  }, [mode, isDataUrl, value]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#0f172a";
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    onChange(canvasRef.current.toDataURL("image/png"));
  };

  const clearCanvas = () => {
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    onChange("");
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">{label}</span>
        <div className="flex gap-1 rounded-md bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("type");
              if (isDataUrl) onChange("");
            }}
            className={`rounded px-2 py-1 font-medium ${
              mode === "type" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            Type Name
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("draw");
              if (!isDataUrl) onChange("");
            }}
            className={`rounded px-2 py-1 font-medium ${
              mode === "draw" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            Draw Pad
          </button>
        </div>
      </div>

      {mode === "type" ? (
        <input
          type="text"
          value={isDataUrl ? "" : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
        />
      ) : (
        <div className="space-y-1.5">
          <canvas
            ref={canvasRef}
            width={340}
            height={90}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="w-full touch-none rounded-lg border border-dashed border-slate-400 bg-white"
          />
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Sign inside the box with finger or mouse</span>
            <button
              type="button"
              onClick={clearCanvas}
              className="font-semibold text-red-600 hover:underline"
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
