import { useLayoutEffect, useMemo, useRef } from 'react';
import logoUrl from '../assets/bnhs_logo.png?url';
import { CARD, chunkSheets, passCardShapes } from '../../shared/tempPassCard.js';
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

function Shape({ shape, images }) {
  const { type, x, y, width, height, fill } = shape;
  if (type === 'rect') return <rect {...{ x, y, width, height, fill }} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash?.join(' ')} />;
  if (type === 'path') return <path d={shape.d} fill={fill} />;
  if (type === 'image') {
    return <image href={images[shape.image]} {...{ x, y, width, height }} preserveAspectRatio={shape.image === 'photo' ? 'xMidYMid slice' : undefined} />;
  }
  const at = shape.rotate ? { transform: `translate(${x} ${y}) rotate(${shape.rotate})` } : { x, y };
  return (
    <BoundedText {...at} textAnchor={shape.anchor} fontSize={shape.fontSize} fontWeight={shape.fontWeight} fill={fill}
      letterSpacing={shape.letterSpacing} maxWidth={shape.maxWidth} pinned={shape.pinned}>{shape.text}</BoundedText>
  );
}

export function TempPassCard({ name, sectionLine, lrn, photoSrc, qrSrc, principalName, principalTitle }) {
  const images = { logo: logoUrl, photo: photoSrc, qr: qrSrc };
  return (
    <svg className="temp-pass-card" viewBox={`0 0 ${CARD.width} ${CARD.height}`} role="img" aria-label={`Temporary ID pass for ${name}`}
      xmlns="http://www.w3.org/2000/svg" fontFamily="Arial, Helvetica, sans-serif">
      {passCardShapes({ name, sectionLine, lrn, principalName, principalTitle, hasPhoto: !!photoSrc })
        .map((shape, i) => <Shape key={i} shape={shape} images={images} />)}
    </svg>
  );
}

// passes: [{ studentId, name, sectionLine, lrn, photoSrc, qrSrc, principalName, principalTitle }]
export function TempPassSheets({ passes }) {
  const sheets = useMemo(() => chunkSheets(passes), [passes]);
  return (
    <div className="temp-pass-sheets">
      <style>{TEMP_PASS_PRINT_STYLES}</style>
      {sheets.map((sheet, index) => (
        <div className="temp-pass-sheet" key={index}>
          {sheet.map(({ studentId, name, sectionLine, lrn, photoSrc, qrSrc, principalName, principalTitle }) => (
            <TempPassCard key={studentId} {...{ name, sectionLine, lrn, photoSrc, qrSrc, principalName, principalTitle }} />
          ))}
        </div>
      ))}
    </div>
  );
}
