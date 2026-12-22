// An amount in VND: typed as digits, shown with thousand separators, held as
// an integer (money is never a float or a string in the API).
import type { FieldControlProps } from './ui/input';
import { Input } from './ui/input';

export function MoneyInput({
  value,
  onChange,
  max,
  required,
  ...field
}: Partial<FieldControlProps> & {
  value: number | null;
  onChange: (v: number | null) => void;
  max?: number;
  required?: boolean;
}) {
  return (
    <div className="relative">
      <Input
        {...field}
        inputMode="numeric"
        autoComplete="off"
        required={required}
        value={value === null ? '' : value.toLocaleString('vi-VN')}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
          const n = digits === '' ? null : Number(digits);
          onChange(n !== null && max !== undefined ? Math.min(n, max) : n);
        }}
        className="pr-8 tabular-nums"
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">
        ₫
      </span>
    </div>
  );
}
