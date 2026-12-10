import { useId, useLayoutEffect, useMemo, useRef } from 'react';
import logoUrl from '../assets/bnhs_logo.png?url';
import { CARD, FONT_STACKS, chunkSheets, passCardShapes } from '../../shared/tempPassCard.js';
import { TEMP_PASS_PRINT_STYLES } from '../pages/tempPassPrintLayout.js';

export const TEMP_PASS_LOGO_URL = logoUrl;

// Text that must stay within maxWidth (when it has one). When `pinned`, textLength makes the
// renderer squeeze it to exactly that width; otherwise the drawn width is
// measured in the browser and pinned only if the real glyphs run wider.
function BoundedText({ maxWidth, pinned = false, children, ...attrs }) {
  const node = useRef(null);
  useLayoutEffect(() => {
    const el = node.current;
    if (pinned || !maxWidth || !el?.getComputedTextLength) return;
    el.removeAttribute('textLength');
    el.removeAttribute('lengthAdjust');
    if (el.getComputedTextLength() > maxWidth) {
      el.setAttribute('textLength', String(maxWidth));
      el.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  }, [children, maxWidth, pinned]);
  return (
    <text ref={node} {...attrs} {...(pinned ? { textLength: maxWidth, lengthAdjust: 'spacingAndGlyphs' } : {})}>{children}</text>
  );
}

const RATIO = { photo: 'xMidYMid slice', signature: 'xMidYMax meet' };

function Shape({ shape, images, gradientId }) {
  const { type, x, y, width, height } = shape;
  if (type === 'image') return <image href={images[shape.image]} {...{ x, y, width, height }} preserveAspectRatio={RATIO[shape.image]} />;
  if (type === 'text') {
    const at = shape.rotate ? { transform: `translate(${x} ${y}) rotate(${shape.rotate})` } : { x, y };
    return (
      <BoundedText {...at} textAnchor={shape.anchor} fontFamily={FONT_STACKS[shape.font ?? 'plain']} fontSize={shape.fontSize} fontWeight={shape.fontWeight}
        fill={shape.fill} maxWidth={shape.maxWidth} pinned={shape.pinned}>{shape.text}</BoundedText>
    );
  }
  const gradient = shape.fill.stops ? shape.fill : null;
  const fill = gradient ? `url(#${gradientId})` : shape.fill;
  return (
    <>
      {gradient && (
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={gradient.from[0]} y1={gradient.from[1]} x2={gradient.to[0]} y2={gradient.to[1]}>
          {gradient.stops.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />)}
        </linearGradient>
      )}
      {type === 'path' ? <path d={shape.d} fill={fill} />
        : <rect {...{ x, y, width, height, fill }} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash?.join(' ')} />}
    </>
  );
}

export function TempPassCard({ name, sectionLine, photoSrc, qrSrc, signatureSrc, principalName, principalTitle }) {
  const id = useId().replace(/[^\w-]/g, '');
  const images = { logo: logoUrl, photo: photoSrc, qr: qrSrc, signature: signatureSrc };
  return (
    <svg className="temp-pass-card" viewBox={`0 0 ${CARD.width} ${CARD.height}`} role="img" aria-label={`Temporary ID pass for ${name}`}
      xmlns="http://www.w3.org/2000/svg">
      {passCardShapes({ name, sectionLine, principalName, principalTitle, hasPhoto: !!photoSrc, hasSignature: !!signatureSrc })
        .map((shape, i) => <Shape key={i} shape={shape} images={images} gradientId={`pass${id}-${i}`} />)}
    </svg>
  );
}

// passes: [{ studentId, name, sectionLine, photoSrc, qrSrc, signatureSrc, principalName, principalTitle }]
export function TempPassSheets({ passes }) {
  const sheets = useMemo(() => chunkSheets(passes), [passes]);
  return (
    <div className="temp-pass-sheets">
      <style>{TEMP_PASS_PRINT_STYLES}</style>
      {sheets.map((sheet, index) => (
        <div className="temp-pass-sheet" key={index}>
          {sheet.map(({ studentId, name, sectionLine, photoSrc, qrSrc, signatureSrc, principalName, principalTitle }) => (
            <TempPassCard key={studentId} {...{ name, sectionLine, photoSrc, qrSrc, signatureSrc, principalName, principalTitle }} />
          ))}
        </div>
      ))}
    </div>
  );
}
