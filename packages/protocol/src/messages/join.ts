export interface JoinOptions {
  contentVersion: number;
}

export function isCompatibleJoin(value: unknown, version: number): value is JoinOptions {
  return (
    typeof value === 'object' &&
    value !== null &&
    'contentVersion' in value &&
    value.contentVersion === version
  );
}
