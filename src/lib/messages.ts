/** Names a refused file, or counts them when there are several. */
export function rejectedMessage(names: string[], where?: string): string {
  const place = where ? `"${where}"` : 'Recast'
  return names.length === 1
    ? `${names[0]} isn't a type ${place} can use.`
    : `${names.length} files aren't a type ${place} can use.`
}
