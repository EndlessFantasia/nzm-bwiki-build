import assert from 'node:assert/strict';
import {evaluateNormalized} from '../runtime/arithmetic.ts';
const cases={
  '1+2*3':7,'(1+2)*3':9,'3.5/2':1.75,'2**3**2':512,'2**-2':0.25,
  '(-2)**2':4,'-2**2':null,'1/0':null,'2+-3':-1,'2--3':null,'.5+2.':2.5,
  '1+(':null,'1/*2':null,'010+1':9,'1.2.3':null,'2*3.5':7,'3/2/2':0.75,
  '2**2**-1':Math.sqrt(2),'2**(-2**2)':null,'2**((-2)**2)':16,
};
for(const [expr,expected] of Object.entries(cases))assert.equal(evaluateNormalized(expr),expected,expr);
console.log(`${Object.keys(cases).length} normalized expression cases passed.`);
