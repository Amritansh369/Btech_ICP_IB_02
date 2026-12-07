import { useMemo } from 'react';
import { Chessboard } from 'react-chessboard';

export default function Board({
  id = 'gambit-board',
  position,
  orientation = 'white',
  readOnly = false,
  lastMove = null,
  checkSquare = null,
  arrows = [],
  onPieceDrop,
  onPromotionCheck,
  onPromotionPieceSelect,
  customSquareStyles = {},
}) {
  const mergedSquareStyles = useMemo(() => {
    const styles = { ...customSquareStyles };
    if (lastMove?.from) {
      styles[lastMove.from] = {
        backgroundColor: 'rgba(245, 165, 36, 0.35)',
        ...styles[lastMove.from],
      };
    }
    if (lastMove?.to) {
      styles[lastMove.to] = {
        backgroundColor: 'rgba(245, 165, 36, 0.45)',
        ...styles[lastMove.to],
      };
    }
    if (checkSquare) {
      styles[checkSquare] = {
        backgroundColor: 'rgba(229, 72, 77, 0.55)',
        ...styles[checkSquare],
      };
    }
    return styles;
  }, [lastMove, checkSquare, customSquareStyles]);

  return (
    <div className="w-full max-w-[560px] aspect-square rounded-lg overflow-hidden shadow-xl border border-white/10">
      <Chessboard
        id={id}
        position={position}
        boardOrientation={orientation === 'black' || orientation === 'b' ? 'black' : 'white'}
        arePiecesDraggable={!readOnly}
        areArrowsAllowed={!readOnly}
        customArrows={arrows}
        onPieceDrop={readOnly ? () => false : onPieceDrop}
        onPromotionCheck={readOnly ? () => false : onPromotionCheck}
        onPromotionPieceSelect={readOnly ? () => false : onPromotionPieceSelect}
        animationDuration={150}
        customDarkSquareStyle={{ backgroundColor: '#769656' }}
        customLightSquareStyle={{ backgroundColor: '#EEEED2' }}
        customSquareStyles={mergedSquareStyles}
      />
    </div>
  );
}
