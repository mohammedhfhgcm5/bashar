import { useEffect, useState } from 'react'
import { type DamageLevel, type VisionDetectionView } from '@damage/shared'
import { apiBlob } from '../api'
const levelStroke: Record<DamageLevel, string> = {
  LOW: '#2f6f4e',
  MEDIUM: '#a16207',
  HIGH: '#c2410c',
  CRITICAL: '#9f1239',
}

export function ReportImage({
  url,
  file,
  name,
  detections,
}: {
  url?: string
  file?: File
  name: string
  detections: VisionDetectionView[]
}) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let active = true
    let objectUrl = ''
    if (!file && !url) return
    ;(file ? Promise.resolve(file) : apiBlob(url!))
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setSrc(objectUrl)
      })
      .catch(() => {
        if (active) setSrc('')
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url, file])
  if (!src) return <div className="h-48 animate-pulse rounded-xl bg-[#efe6d6]" />
  return (
    <div className="relative overflow-hidden rounded-xl bg-[#1a1a1a]">
      <img src={src} alt={name} className="block h-auto w-full" />
      {detections.length > 0 ? (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          aria-hidden
        >
          {detections.map((detection, index) => {
            const [x, y, w, h] = detection.box
            const stroke = levelStroke[detection.level]
            return (
              <g key={`${detection.classId}-${index}`}>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={`${stroke}33`}
                  stroke={stroke}
                  strokeWidth={0.008}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )
          })}
        </svg>
      ) : null}
      {detections.length > 0 ? (
        <ul className="absolute bottom-2 right-2 left-2 flex flex-wrap gap-1">
          {detections.slice(0, 4).map((detection, index) => (
            <li
              key={`${detection.label}-${index}`}
              className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm"
            >
              {detection.label} · {Math.round(detection.confidence * 100)}٪
            </li>
          ))}
          {detections.length > 4 ? (
            <li className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white">
              +{detections.length - 4}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  )
}
