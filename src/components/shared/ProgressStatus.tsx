import { type CSSProperties, useEffect, useState } from "react";
import { formatElapsed } from "@/components/shared/progressTime";

const LOADER_GRID_SIZE = 3;
const LOADER_DELAY_STEP_MS = 90;
const ELAPSED_TICK_MS = 100;

type LoaderCellStyle = CSSProperties & { "--mbu-loader-delay": string };

type LoaderCell = { key: string; style: LoaderCellStyle };

const LOADER_CELLS: LoaderCell[] = Array.from(
  { length: LOADER_GRID_SIZE * LOADER_GRID_SIZE },
  (_, index) => {
    const row = Math.floor(index / LOADER_GRID_SIZE);
    const column = index % LOADER_GRID_SIZE;
    const delay = (column + Math.abs(row - 1)) * LOADER_DELAY_STEP_MS;
    return {
      key: `cell-${row}-${column}`,
      style: { "--mbu-loader-delay": `${delay}ms` } satisfies LoaderCellStyle,
    };
  }
);

function LoaderGrid(): React.JSX.Element {
  return (
    <span aria-hidden="true" className="mbu-overlay-loader-grid">
      {LOADER_CELLS.map((cell) => (
        <span
          className="mbu-overlay-loader-cell"
          key={cell.key}
          style={cell.style}
        />
      ))}
    </span>
  );
}

type ElapsedProps = {
  startedAt?: number;
};

function Elapsed(props: ElapsedProps): React.JSX.Element {
  const [startedAt] = useState(() => props.startedAt ?? performance.now());
  const [elapsedMs, setElapsedMs] = useState(
    () => performance.now() - startedAt
  );

  useEffect(() => {
    const intervalId = setInterval(() => {
      setElapsedMs(performance.now() - startedAt);
    }, ELAPSED_TICK_MS);
    return () => clearInterval(intervalId);
  }, [startedAt]);

  return (
    <span aria-hidden="true" className="mbu-overlay-status-elapsed">
      {formatElapsed(elapsedMs)}
    </span>
  );
}

type ProgressStatusProps = {
  label?: string;
  startedAt?: number;
  standalone?: boolean;
};

export function ProgressStatus({
  label,
  startedAt,
  standalone,
}: ProgressStatusProps): React.JSX.Element | null {
  const content =
    label === undefined ? null : (
      <>
        <LoaderGrid />
        <span className="mbu-overlay-status-shimmer">{label}</span>
        <Elapsed startedAt={startedAt} />
      </>
    );
  if (standalone) {
    return (
      <div className="mbu-overlay-status" role="status">
        {content}
      </div>
    );
  }
  return content;
}
