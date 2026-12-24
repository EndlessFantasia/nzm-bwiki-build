// Native MediaWiki canonical JSON may expand large structured values past its
// page-size cap. An envelope holds compact JSON text without reindenting it.
const isChunk = (value: any): value is {chunk:string} => !!value && typeof value === 'object' &&
  Object.keys(value).length === 1 && typeof value.chunk === 'string';

export async function readReleaseJson(url:string, parts?:string[], signal?:AbortSignal):Promise<any> {
  const get = async (part:string) => {
    const response = await fetch(part, {credentials:'omit', signal});
    if (!response.ok) throw new Error('Release JSON '+response.status);
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (type === 'text/plain' || type === 'text/x-wiki') return {chunk:await response.text()};
    return response.json();
  };
  if(parts?.length) {
    const chunks=await Promise.all(parts.map(get));
    if(chunks.length===1&&!isChunk(chunks[0]))return chunks[0];
    if(!chunks.every(isChunk))throw new Error('Invalid release JSON parts');
    return JSON.parse(chunks.map(part=>part.chunk).join(''));
  }
  const value=await get(url);
  return isChunk(value)?JSON.parse(value.chunk):value;
}
