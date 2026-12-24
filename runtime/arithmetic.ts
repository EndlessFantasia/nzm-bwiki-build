// Compatible with the source Calculator's *normalized* numeric-expression grammar.
// The production BWIKI/browser CSP need not authorize eval/new Function.
export function evaluateNormalized(input: string): number | null {
  if(!/^[\d+\-*/().]+$/.test(input)||/\+\+|--|\/\/|\/\*/.test(input))return null;
  let i=0;
  type Value={n:number,power?:boolean};
  const eat=(s:string)=>input.startsWith(s,i)?(i+=s.length,true):false;
  function atom():Value {
    if(eat('(')){const n=add();if(!eat(')'))throw Error('Missing )');return {n};}
    const m=/^(?:\d+\.?\d*|\.\d+)/.exec(input.slice(i));
    if(!m)throw Error('Missing number');i+=m[0].length;
    // The previous implementation used a non-strict JavaScript expression;
    // preserve its classic integer-octal interpretation for 0-prefixed digits.
    const n=/^0[0-7]+$/.test(m[0])?parseInt(m[0],8):Number(m[0]);
    return {n};
  }
  function power():Value {const a=atom();return eat('**')?{n:a.n**unary().n,power:true}:a;}
  function unary():Value {
    const sign=eat('+')?1:eat('-')?-1:0;
    if(!sign)return power();
    const v=unary();if(v.power)throw Error('Unary base of exponent must be parenthesized');
    return {n:sign*v.n};
  }
  function mul():number {
    let n=unary().n;
    while(i<input.length){if(input.startsWith('**',i))break;if(eat('*'))n*=unary().n;else if(eat('/'))n/=unary().n;else break;}
    return n;
  }
  function add():number {
    let n=mul();while(i<input.length){if(eat('+'))n+=mul();else if(eat('-'))n-=mul();else break;}return n;
  }
  try{const result=add();return i===input.length&&Number.isFinite(result)?result:null;}catch{return null;}
}
