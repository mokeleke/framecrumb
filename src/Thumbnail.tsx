import type { Step } from './types'

export function Thumbnail({ step }: { step: Step }) {
  return (
    <span className="thumbnail">
      <span
        style={{
          aspectRatio: step.width / step.height,
          width: `min(100%, ${(step.width / step.height) * 48}px)`,
        }}
      >
        <img alt="" src={step.src} draggable={false} />
        {step.marks.map((m, i) =>
          m.kind === 'mask' ? (
            <span
              key={i}
              style={{
                left: m.x * 100 + '%',
                top: m.y * 100 + '%',
                width: m.w * 100 + '%',
                height: m.h * 100 + '%',
              }}
            />
          ) : null,
        )}
      </span>
    </span>
  )
}
