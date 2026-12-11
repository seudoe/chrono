/** Stands in for `node:net`: telling addresses from names. */
export const isIPv4 = (value: string): boolean =>
  /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(value);
export const isIPv6 = (value: string): boolean =>
  value.includes(':') && URL.canParse(`http://[${value}]/`);
export const isIP = (value: string): 0 | 4 | 6 => (isIPv4(value) ? 4 : isIPv6(value) ? 6 : 0);
