/**
 * The collection an asset belongs to, as two columns. Looked up per row rather
 * than joined: some assets are in two, and a join would list those rows twice.
 */
export function collectionColumns(asset: string): string {
  const pick = (column: "slug" | "name") =>
    `(SELECT t.${column} FROM tag_assets ta JOIN tags t ON t.id = ta.tag_id
       WHERE ta.asset = ${asset} AND t.tag_type = 'collection' ORDER BY t.id LIMIT 1) AS collection_${column}`;
  return `${pick("slug")}, ${pick("name")}`;
}
