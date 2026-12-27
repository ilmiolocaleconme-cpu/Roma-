import t from "node:test"; import assert from "node:assert"; import { isDeepStrictEqual as eq } from "node:util";
const opt=(a,b)=>typeof a==="function"?[a,typeof b==="number"?{timeout:b}:{}]:[b,a||{}];
export const describe=(n,f)=>t.describe(n,f); describe.skip=()=>{};
export const it=(n,a,b)=>{const[f]=opt(a,b);return t.it(n,f)}; it.skip=()=>{}; it.each=(L)=>(n,f)=>L.forEach((v)=>t.it(n+" "+JSON.stringify(v),()=>Array.isArray(v)?f(...v):f(v))); export const test=it;
export const beforeAll=t.before, afterAll=t.after, beforeEach=t.beforeEach, afterEach=t.afterEach;
const m=(x,not=false,msg="")=>{const ok=(c,w)=>{if(!!c===not)throw new assert.AssertionError({message:`${msg} ${w}: ${String(JSON.stringify(x))?.slice(0,300)}`})};
const strip=(v)=>v&&typeof v==="object"&&!ArrayBuffer.isView(v)&&!(v instanceof Map)&&!(v instanceof Set)?(Array.isArray(v)?v.map(strip):Object.fromEntries(Object.entries(v).filter(([,q])=>q!==undefined).map(([k,q])=>[k,strip(q)]))):v;
const match=(a,b)=>b&&typeof b==="object"?Object.keys(b).every(k=>match(a?.[k],b[k])):Object.is(a,b);
const r={toBe:(y)=>ok(Object.is(x,y),"toBe "+String(y).slice(0,200)),toEqual:(y)=>ok(eq(strip(x),strip(y)),"toEqual "+JSON.stringify(y)?.slice(0,300)),toStrictEqual:(y)=>ok(eq(x,y),"strict"),
toBeGreaterThan:(y)=>ok(x>y,"> "+y),toBeGreaterThanOrEqual:(y)=>ok(x>=y,">= "+y),toBeLessThan:(y)=>ok(x<y,"< "+y),toBeLessThanOrEqual:(y)=>ok(x<=y,"<= "+y),
toBeCloseTo:(y,d=2)=>ok(Math.abs(x-y)<10**-d/2,"~ "+y),toBeTruthy:()=>ok(x,"truthy"),toBeFalsy:()=>ok(!x,"falsy"),toBeNull:()=>ok(x===null,"null"),toBeUndefined:()=>ok(x===undefined,"undef"),toBeDefined:()=>ok(x!==undefined,"def"),toBeNaN:()=>ok(Number.isNaN(x),"nan"),
toContain:(y)=>ok(x.includes?x.includes(y):[...x].includes(y),"contain "+y),toContainEqual:(y)=>ok([...x].some(v=>eq(v,y)),"containEqual"),toHaveLength:(n)=>ok(x.length===n,"len "+n),toMatch:(y)=>ok(typeof y==="string"?x.includes(y):y.test(x),"match "+y),toMatchObject:(y)=>ok(match(x,y),"matchObj "+JSON.stringify(y)?.slice(0,200)),toHaveProperty:(k)=>ok(x!=null&&k in x,"prop "+k),toBeInstanceOf:(c)=>ok(x instanceof c,"inst"),
toThrow:(y)=>{let e=null;try{x()}catch(q){e=q}ok(e&&(y===undefined||(typeof y==="string"?e.message.includes(y):y instanceof RegExp?y.test(e.message):true)),"throw "+y+" / "+e?.message)}};return r};
export const expect=(x,msg)=>{const r=m(x,false,msg);r.not=m(x,true,msg);return r}; export const vi={fn:(f=()=>{})=>f};
