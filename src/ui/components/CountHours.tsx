import { formatHours } from '../../engine/zones';
import { useCountUp } from '../motion';

/** Heures qui défilent jusqu'à leur valeur. */
export function CountHours({ hours, className }: { hours: number; className?: string }) {
  const shown = useCountUp(hours);
  // Arrondi à la minute pendant le défilement, valeur exacte à la fin.
  return <span className={className}>{formatHours(Math.abs(shown - hours) < 1 / 120 ? hours : Math.round(shown * 60) / 60)}</span>;
}
