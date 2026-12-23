import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { loadFrameImage } from '../api/frameImage'

interface Props {
  src: string
  alt?: string
  className?: string
  style?: CSSProperties
  onError?: () => void
}

/** 鉴权帧图：<img> 直连必 401，改走 blob 通道（见 api/frameImage.ts）。 */
export function FrameImage({ src, alt, className, style, onError }: Props) {
  const [objectUrl, setObjectUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  useEffect(() => {
    if (!src) return
    let disposed = false
    setObjectUrl('')
    setFailed(false)
    loadFrameImage(src)
      .then((url) => {
        if (!disposed) setObjectUrl(url)
      })
      .catch(() => {
        if (disposed) return
        setFailed(true)
        onErrorRef.current?.()
      })
    return () => {
      disposed = true
    }
  }, [src])

  if (!src || failed || !objectUrl) return null
  return <img src={objectUrl} alt={alt} className={className} style={style} />
}
