// Native MediaWiki canonical JSON may expand large structured values past its
// page-size cap. An envelope holds compact JSON text without reindenting it.
const isChunk = (value: any): value is {chunk:string} => !!value && typeof value === 'object' &&
  Object.keys(value).length === 1 && typeof value.chunk === 'string';

const RETRY_STATUS = new Set([429, 500, 502, 503, 504, 514]);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function readReleaseJson(url:string, parts?:string[], signal?:AbortSignal):Promise<any> {
  const hostReader = (globalThis as any).__NZM_BWIKI__?.readJson;
  if (!signal && typeof hostReader === 'function') {
    return hostReader(url, parts);
  }
  const get = async (part:string) => {
    const delays = [450, 1000, 1800];
    let lastErr: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const response = await fetch(part, {credentials:'omit', signal});
        if (!response.ok) {
          lastErr = new Error('Release JSON ' + response.status);
          if (!RETRY_STATUS.has(response.status) || attempt === delays.length) throw lastErr;
        } else {
          const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
          if (type === 'text/plain' || type === 'text/x-wiki') return {chunk:await response.text()};
          return response.json();
        }
      } catch (err) {
        if (signal?.aborted || attempt === delays.length) throw err;
        lastErr = err;
      }
      await sleep(delays[attempt]);
    }
    throw lastErr;
  };
  if(parts?.length) {
    const chunks:any[] = [];
    for (const part of parts) chunks.push(await get(part));
    if(chunks.length===1&&!isChunk(chunks[0]))return chunks[0];
    if(!chunks.every(isChunk))throw new Error('Invalid release JSON parts');
    return JSON.parse(chunks.map(part=>part.chunk).join(''));
  }
  const value=await get(url);
  return isChunk(value)?JSON.parse(value.chunk):value;
}
