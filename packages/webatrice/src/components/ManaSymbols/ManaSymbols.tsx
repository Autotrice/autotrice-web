import { isManaToken, manaCostTokens } from './manaTokens';
import { getManaSymbolAspect, getManaSymbolUrl } from './manaSymbolUrls';

export function ManaSymbol({ token, size }: { token: string; size: number | string }) {
  const src = getManaSymbolUrl(token);
  if (!src) {
    // No bundled picture for this code ({E}, {CHAOS}, ...): show the code itself, no request.
    return <span className="inline-block align-text-bottom">{token}</span>;
  }
  // Size via CSS style, not HTML width/height attrs, so em/rem/% work. `size` is the height; a wide
  // symbol (the million) keeps its natural width at that height, the rest are square.
  const aspect = getManaSymbolAspect(token);
  const width = aspect === 1 ? size : typeof size === 'number' ? size * aspect : `calc(${size} * ${aspect})`;
  return (
    <img
      src={src}
      alt={token}
      style={{ width, height: size }}
      className="inline-block align-text-bottom"
      draggable={false}
    />
  );
}

export function ManaSymbols({
  cost,
  size = 14,
  className,
}: {
  cost: string;
  size?: number | string;
  className?: string;
}) {
  const tokens = manaCostTokens(cost);
  if (tokens.length === 0) {
    return null;
  }
  return (
    <span className={`inline-flex items-center gap-0.5 align-middle ${className ?? ''}`}>
      {tokens.map((tok, i) => (
        <ManaSymbol key={i} token={tok} size={size} />
      ))}
    </span>
  );
}

export function SymbolText({ text, size = 12 }: { text: string; size?: number }) {
  const parts = text.split(/(\{[^}]+\})/g);
  return (
    <>
      {parts.map((p, i) => {
        if (isManaToken(p)) {
          return <ManaSymbol key={i} token={p} size={size} />;
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}
