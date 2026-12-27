import { Icon } from '@/components/Icon/Icon';
import { useTranslation } from 'react-i18next';

interface Props {
  className: string;
  disabled: boolean;
  onFormat: (command: string) => void;
  underline?: boolean;
}

const tools = ['bold', 'italic', 'underline'] as const;

/** 滑鼠操作保留編輯區選取文字，鍵盤和讀屏則提供完整指令名稱。 */
export function NoteFormatButtons({ className, disabled, onFormat, underline = false }: Props) {
  const { t } = useTranslation();
  return tools.map((command) => {
    if (!underline && command === 'underline') return null;
    const label = t(`journal.${command}`);
    return (
      <button
        key={command}
        type="button"
        className={className}
        aria-label={label}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onFormat(command)}
      >
        <Icon name={command} size={18} />
      </button>
    );
  });
}
