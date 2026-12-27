import { PORTFOLIO } from '@/lib/apiConfig';
import { useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { useDialogFocus } from '@/components/Modal/useDialogFocus';
import { TimePicker } from '@/components/TimePicker/TimePicker';
import { BrandLogo } from '@/components/BrandLogo/BrandLogo';
import { MAX_JOURNAL_IMAGES } from '@/lib/imagePaste';
import { phases, MAX_CAPTION, MAX_PINS, readReview, type Review, type Pin } from '@/lib/chartReview';
import { ChartStage, type StageHandle } from './ChartStage';
import styles from './ChartReview.module.css';

interface Props {
  date: string;
  symbol?: string;
  strategies?: string[];
  images: HTMLImageElement[];
  current: HTMLImageElement;
  initialPin?: number;
  busy: boolean;
  status: string;
  demo: boolean;
  drop: { onDrop: (e: DragEvent) => void; onDragOver: (e: DragEvent) => void; onDragLeave: (e: DragEvent) => void };
  onPaste: (e: ClipboardEvent) => void;
  onClose: () => void;
  onSelect: (image: HTMLImageElement | null) => void;
  onAdd: () => void;
  onSave: (image: HTMLImageElement, review: Review | null) => void;
}

interface ToolProps {
  icon: IconName;
  label: string;
  run: () => void;
  disabled?: boolean;
  active?: boolean;
}

function Tool({ icon, label, run, disabled, active }: ToolProps) {
  return <button type="button" aria-label={label} data-hint={label} onClick={run}
    disabled={disabled} aria-pressed={active}><Icon name={icon} size={19} /></button>;
}

export function ChartReview(props: Props) {
  const { t, i18n } = useTranslation();
  const { date, symbol, images, current, onSelect, onSave, onClose, demo, status } = props;
  const [mode, setMode] = useState<'mark' | 'remove' | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [removed, setRemoved] = useState<{ pin: Pin; index: number } | null>(null);
  const stage = useRef<StageHandle>(null);
  const fields = useRef<Array<HTMLTextAreaElement | null>>([]);
  const pending = useRef<number | null>(null);
  const nav = useRef<HTMLElement>(null);
  // 讀取 img.src 會重新處理內嵌圖檔，輸入文字不必更新整列圖片來源。
  const sources = useMemo(() => images.map(img => img.getAttribute('src') ?? ''), [images]);
  const index = images.indexOf(current);
  const review = readReview(current.dataset.review, index);
  const { pins, phase, time } = review;
  const mark = mode === 'mark';
  const remove = mode === 'remove';
  const panel = useDialogFocus(true, () => {
    if (mode) setMode(null);
    else if (zoomed) stage.current?.fit();
    else onClose();
  });

  useLayoutEffect(() => {
    setMode(null);
    setActive(props.initialPin ?? null);
    setRemoved(null);
    pending.current = null;
  }, [current, props.initialPin]);

  useLayoutEffect(() => {
    if (pending.current === null) return;
    fields.current[pending.current]?.focus();
    pending.current = null;
  }, [pins.length]);

  function save(next: Partial<Review>) {
    onSave(current, { ...review, ...next });
  }

  function updatePin(index: number, change: Partial<Pin>) {
    setActive(index);
    save({ pins: pins.map((p, i) => i === index ? { ...p, ...change } : p) });
  }

  function insert(index: number, pin: Pin) {
    if (pins.length >= MAX_PINS) return;
    const next = [...pins];
    next.splice(index, 0, pin);
    pending.current = index;
    save({ pins: next });
    setMode(null);
    setRemoved(null);
  }

  function navigate(e: KeyboardEvent) {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey ||
        !e.currentTarget.contains(e.target as Node) || e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement || mode) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = (images.length + index + (e.key === 'ArrowRight' ? 1 : -1)) % images.length;
    onSelect(images[next]);
    if (nav.current?.contains(e.target as Node)) nav.current.querySelectorAll('button')[next]?.focus();
  }

  const saveLabel = demo ? t('shell.demoShort') : status === 'idle' ? '' :
    status === 'error' ? t('journal.saveFailed') : t('journal.' + status);
  const changeTime = (value: string) => save({ time: value });
  const closeLabel = t('gallery.close');

  return createPortal(
    <div ref={panel} role="dialog" aria-modal="true" aria-label={t('gallery.title')}
      className={styles.paper} tabIndex={-1} onKeyDown={navigate} onPaste={props.onPaste} {...props.drop}>
      <div className={styles.inner}>
        <header className={styles.top}>
          <BrandLogo /><span>{t('gallery.title')}</span>
          <small role="status" data-error={status === 'error' || undefined} data-hint={saveLabel || undefined}>
            {saveLabel}
          </small>
          <button type="button" aria-label={closeLabel} data-hint={closeLabel} onClick={onClose} data-initial-focus>
            <Icon name="close" size={21} />
          </button>
        </header>
        <div className={styles.layout}>
          <div className={styles.date}>
            <div>{date.slice(5, 7)}<span>/</span>{date.slice(-2)}</div>
            <small>{date.slice(0, 4)} <span>·</span> {new Date(date + 'T12:00:00').toLocaleDateString(i18n.language, { weekday: 'long' })}</small>
          </div>
          <nav ref={nav} aria-label={t('gallery.title')}>
            {images.map((img, i) => {
              const item = readReview(img.dataset.review, i);
              const label = t('gallery.' + item.phase);
              return (
                <button type="button" key={i} aria-current={current === img} onClick={() => onSelect(img)}
                  aria-label={[label, item.time, t('gallery.image', { n: i + 1 })].filter(Boolean).join(' · ')}>
                  <img src={sources[i]} alt="" draggable={false} />
                  <span>{label}<small>{item.time ?? String(i + 1).padStart(2, '0')}</small></span>
                </button>
              );
            })}
          </nav>
          <div className={styles.tools}>
            <strong>{symbol ?? t('journal.dailyTitle')}</strong>
            <small>{index + 1} / {images.length}</small>
            {!PORTFOLIO && <Tool icon={props.busy ? 'spinner' : 'image'} label={t('gallery.add')} run={props.onAdd}
              disabled={props.busy || images.length >= MAX_JOURNAL_IMAGES} />}
            <Tool icon="pin" label={t('gallery.mark')} run={() => setMode(mark ? null : 'mark')}
              active={mark} disabled={pins.length >= MAX_PINS} />
            <Tool icon={zoomed ? 'fit' : 'zoom'} label={t(zoomed ? 'gallery.reset' : 'gallery.zoom')}
              active={zoomed} run={() => stage.current?.toggle()} />
            {!PORTFOLIO && <Tool icon="trash" label={t('journal.deleteImage')} active={remove} disabled={props.busy}
              run={() => setMode(remove ? null : 'remove')} />}
          </div>
          <div className={styles.phases} role="group" aria-label={t('gallery.phase')}>
            {remove ? <>
              <span role="alert">{t('gallery.delete')}</span>
              <Tool icon="close" label={t('gallery.cancel')} run={() => setMode(null)} />
              <Tool icon="check" label={t('gallery.confirm')} run={() => {
                const next = images[index + 1] ?? images[index - 1] ?? null;
                onSave(current, null);
                onSelect(next);
              }} />
            </> : mark ? <span role="status">{t('gallery.markHint')}</span> : phases.map(id => (
              <button type="button" key={id} aria-pressed={phase === id}
                onClick={() => save({ phase: id })}>{t('gallery.' + id)}</button>
            ))}
          </div>
          <div className={styles.time}>
            <TimePicker key={index} label={t('gallery.time')} value={time ?? ''} onChange={changeTime}>
              <input type="time" aria-label={t('gallery.time')} value={time ?? ''} onChange={e => changeTime(e.target.value)} />
            </TimePicker>
          </div>
          <div className={styles.main}>
            <ChartStage key={index + '-' + images.length} ref={stage} image={current} src={sources[index]} pins={pins} active={active}
              mark={mark} onZoom={setZoomed} onAdd={point => insert(pins.length, { ...point, text: '' })}
              onFocus={i => { setMode(null); fields.current[i]?.focus(); }} onMove={updatePin} />
            <div className={styles.rows}>
              {pins.map((pin, i) => (
                <div key={i} data-active={active === i || undefined}>
                  <button type="button" className={styles.locate} aria-label={t('gallery.locate', { n: i + 1 })}
                    data-hint={t('gallery.locate', { n: i + 1 })} onClick={() => {
                      setActive(i);
                      stage.current?.reveal(pin);
                    }}>{String(i + 1).padStart(2, '0')}</button>
                  <textarea rows={1} ref={el => { fields.current[i] = el; }} onFocus={() => setActive(i)}
                    aria-label={t('gallery.point', { n: i + 1 })} maxLength={MAX_CAPTION}
                    placeholder={t('gallery.note')} value={pin.text}
                    onChange={e => updatePin(i, { text: e.target.value })} />
                  <Tool icon="close" label={t('gallery.remove', { n: i + 1 })} run={() => {
                    setRemoved({ index: i, pin });
                    setActive(null);
                    save({ pins: pins.filter((_, j) => i !== j) });
                  }} />
                </div>
              ))}
              {removed && <div className={styles.removed}>
                <span role="status">{t('gallery.removed', { n: removed.index + 1 })}</span>
                <Tool icon="undo" label={t('journal.undo')} run={() => insert(removed.index, removed.pin)} />
              </div>}
            </div>
            {!!props.strategies?.length && <div className={styles.strategies}>
              {props.strategies.map((name, i) => <span key={i}>{name}</span>)}
            </div>}
          </div>
        </div>
      </div>
    </div>, document.body,
  );
}
