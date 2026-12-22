/**
 * PlayButton - 播放/暂停按钮（28px 精致圆形，暖金色调）
 *
 * 起播缓冲态（buffering）：显示旋转圈并禁用点击，避免起播缓冲期间的重复触发。
 */

import { Loader2 } from 'lucide-react'

interface PlayButtonProps {
  isPlaying: boolean
  onClick: () => void
  /** 起播缓冲中（禁用 + 旋转圈） */
  buffering?: boolean
}

function PlayButton({ isPlaying, onClick, buffering = false }: PlayButtonProps) {
  const title = buffering ? '起播缓冲中' : isPlaying ? '暂停' : '播放'

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={buffering}
      className={[
        'flex size-7 items-center justify-center rounded-full',
        'transition-all duration-150',
        buffering ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:scale-110 active:scale-95',
      ].join(' ')}
      style={{
        background: 'linear-gradient(135deg, #F59E0B 0%, #B45309 100%)',
        boxShadow: '0 2px 6px rgba(245, 158, 11, 0.35), inset 0 1px 0 rgba(255,255,255,0.2)',
      }}
      title={title}
      aria-label={title}
    >
      {buffering ? (
        <Loader2 className="size-3.5 animate-spin text-white" />
      ) : isPlaying ? (
        <svg viewBox="0 0 24 24" className="size-3 fill-white">
          <rect x="6" y="5" width="4" height="14" rx="1" />
          <rect x="14" y="5" width="4" height="14" rx="1" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-3 fill-white translate-x-px">
          <path d="M8 5v14l11-7z" />
        </svg>
      )}
    </button>
  )
}

export default PlayButton
