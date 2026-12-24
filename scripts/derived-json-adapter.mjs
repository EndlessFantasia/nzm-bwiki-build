const adapters={
  'components/SearchPalette.tsx':{
    pattern:/fetch\(getAssetPath\("\/search-index\.json"\), \{ signal: controller\.signal \}\)\s*\.then\(\(response\) => \{\s*if \(!response\.ok\) throw new Error\(String\(response\.status\)\);\s*return response\.json\(\);\s*\}\)/g,
    replacement:'fetchPublicJson("/search-index.json", { signal: controller.signal })'
  },
  'components/DamageCalculator.tsx':{
    pattern:/fetch\(getAssetPath\("\/weapon-stats\.json"\)\)\s*\.then\(\(r\) => r\.json\(\)\)/g,
    replacement:'fetchPublicJson("/weapon-stats.json")'
  }
};
export function adaptDerivedJsonConsumer(id,code){
  const adapter=adapters[id];if(!adapter)return null;
  const importPattern=/import \{ getAssetPath \} from "@\/lib\/path";/g;
  if([...code.matchAll(importPattern)].length!==1||[...code.matchAll(adapter.pattern)].length!==1)throw Error('Derived JSON consumer boundary changed: '+id);
  return code.replace(importPattern,'import { getAssetPath, fetchPublicJson } from "@/lib/path";').replace(adapter.pattern,adapter.replacement);
}
