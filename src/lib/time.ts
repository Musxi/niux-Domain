const partsOf = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour'),
    minute: pick('minute'),
  };
};

export function formatBeijingDate(iso: string): string {
  const parts = partsOf(iso);
  if (!parts) return iso.slice(0, 10);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function formatBeijingDateTime(iso: string): string {
  const parts = partsOf(iso);
  if (!parts) return iso.slice(0, 16).replace('T', ' ');
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
