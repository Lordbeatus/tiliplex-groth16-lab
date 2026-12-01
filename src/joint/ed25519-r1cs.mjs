// Non-native Ed25519 arithmetic inside the BLS12-381 R1CS. Bounds make each
// limb equation an integer equation, not only an equality modulo the SNARK
// field. Keys are validated, compiled configuration constants, never peer keys.
import {mod,inverse} from './r1cs.mjs';
import {ED_P,ED_L,ED_D,ED_G,ED_I,edAdd,edMul,edDecode,validateEdKey,little} from './ed25519.mjs';
import {sha512,digestBytes} from './sha2.mjs';
const B=1n<<85n,MASK=B-1n;
const limbs=n=>[n&MASK,(n>>85n)&MASK,(n>>170n)&MASK];
const fixedTables=new Map();
function tablesFor(points,windows,indexBits){
  const identity=points.map(p=>[p.x,p.y,p.z,p.t].join(':')).join('|')+'/'+windows+'/'+indexBits;
  if(fixedTables.has(identity))return fixedTables.get(identity);
  const tables=[];let scaled=points;
  for(let w=0;w<windows;w++){
    const row=[];
    for(let key=0;key<(1<<indexBits);key++){
      let p=ED_I;const base=scaled[key]??ED_I;
      for(let digit=0;digit<256;digit++){row.push(p);p=edAdd(p,base);}
    }
    // One inverse for the complete fixed row. These tables depend only on
    // compiled public keys, never on a changing scalar, signature or proof.
    const products=[];let product=1n;
    for(const p of row){products.push(product);product=product*p.z%ED_P;}
    let inv=inverse(product,ED_P);const normalized=Array(row.length);
    for(let i=row.length-1;i>=0;i--){const zinv=inv*products[i]%ED_P;inv=inv*row[i].z%ED_P;const x=row[i].x*zinv%ED_P,y=row[i].y*zinv%ED_P;
      normalized[i]=w===0?{x,y,t:x*y%ED_P}:{minus:mod(y-x,ED_P),plus:(y+x)%ED_P,dt:2n*ED_D*x%ED_P*y%ED_P};}
    tables.push(normalized);scaled=scaled.map(p=>edMul(p,256n));
  }
  fixedTables.set(identity,tables);return tables;
}
export class EdField {
  constructor(b){this.b=b;this.p=limbs(ED_P);}
  constant(v){v=mod(v,ED_P);return {v,l:limbs(v).map(x=>this.b.c(x)),constant:true};}
  allocate(v,{canonical=true}={}){
    const b=this.b,l=limbs(v).map(x=>b.wire(x)),bits=l.map(x=>b.bits(x,85));
    if(canonical)this.canonical(l,bits);
    return {v,l,bits,constant:false};
  }
  canonical(l,bits){
    const b=this.b;
    // p = (B-1) B^2 + (B-1) B + (B-19). Only the last 19
    // 255-bit encodings are excluded. This test does not pack 255 bits in Fr.
    const highMax=b.mul(b.equal(l[2],MASK),b.equal(l[1],MASK));
    const lowLess=b.lessConstant(bits?.[0]??b.bits(l[0],85),B-19n);
    b.eq(b.mul(highMax,b.not(lowLess)),0,'canonical Ed25519 field');
  }
  inputFromBits(bits){
    const b=this.b,l=[0,1,2].map(i=>b.pack(bits.slice(i*85,(i+1)*85))),v=bits.reduce((n,x,i)=>n+(x.value<<BigInt(i)),0n);
    this.canonical(l,[bits.slice(0,85),bits.slice(85,170),bits.slice(170,255)]);return {v,l,bits:[bits.slice(0,85),bits.slice(85,170),bits.slice(170,255)],constant:false};
  }
  equal(a,c,label='non-native equality'){for(let i=0;i<3;i++)this.b.eq(a.l[i],c.l[i],label);}
  add(a,c,subtract=false){
    if(a.constant&&c.constant)return this.constant(a.v+(subtract?-c.v:c.v));
    const b=this.b,raw=a.v+(subtract?-c.v:c.v),v=mod(raw,ED_P),out=this.allocate(v),q=subtract?(raw<0n?1n:0n):(raw>=ED_P?1n:0n),qw=b.bit(b.wire(q));
    let carry=0n,cw=b.c(0);
    for(let i=0;i<3;i++){
      const delta=a.l[i].value+(subtract?-c.l[i].value:c.l[i].value)-out.l[i].value+(subtract?q:-q)*this.p[i]+carry;
      const next=delta/B;const enc=b.wire(next+4n);b.bits(enc,3);const nc=b.sub(enc,4);
      b.eq(b.add(a.l[i],b.scale(c.l[i],subtract?-1n:1n),b.scale(out.l[i],-1n),b.scale(qw,(subtract?1n:-1n)*this.p[i]),cw),b.scale(nc,B),'Ed25519 add/sub carry');carry=next;cw=nc;
    }
    b.eq(cw,0,'Ed25519 final add carry');return out;
  }
  sub(a,c){return this.add(a,c,true);}
  mul(a,c){
    if(a.constant&&c.constant)return this.constant(a.v*c.v);
    const b=this.b,product=a.v*c.v,v=mod(product,ED_P),out=this.allocate(v),q=(product-v)/ED_P,ql=limbs(q).map(x=>b.wire(x));for(const x of ql)b.bits(x,85);
    let carry=0n,cw=b.c(0);
    for(let k=0;k<6;k++){
      const terms=[];let numeric=carry;
      for(let i=0;i<3;i++)if(k-i>=0&&k-i<3){terms.push(b.mul(a.l[i],c.l[k-i]),b.scale(ql[i],-this.p[k-i]));numeric+=a.l[i].value*c.l[k-i].value-ql[i].value*this.p[k-i];}
      if(k<3){terms.push(b.scale(out.l[k],-1n));numeric-=out.l[k].value;}
      const next=numeric/B,encoded=b.wire(next+4n*B);b.bits(encoded,88);const nc=b.sub(encoded,4n*B);
      b.eq(b.add(...terms,cw),b.scale(nc,B),'Ed25519 multiplication carry');carry=next;cw=nc;
    }
    b.eq(cw,0,'Ed25519 final multiplication carry');return out;
  }
  select(bit,yes,no){return {v:bit.value?yes.v:no.v,l:yes.l.map((x,i)=>this.b.select(bit,x,no.l[i])),constant:false};}
  pointConstant(p){return Object.fromEntries(['x','y','z','t'].map(k=>[k,this.constant(p[k])]));}
  pointAdd(p,q){
    const a=this.mul(this.sub(p.y,p.x),this.sub(q.y,q.x)),c=this.mul(this.add(p.y,p.x),this.add(q.y,q.x));
    const d=this.mul(this.mul(p.t,q.t),this.constant(2n*ED_D)),e=this.mul(this.mul(p.z,q.z),this.constant(2n));
    const f=this.sub(c,a),g=this.sub(e,d),h=this.add(e,d),j=this.add(c,a);
    return {x:this.mul(f,g),y:this.mul(h,j),z:this.mul(g,h),t:this.mul(f,j)};
  }
  mixedAdd(p,q){
    const a=this.mul(this.sub(p.y,p.x),q.minus),c=this.mul(this.add(p.y,p.x),q.plus);
    const d=this.mul(p.t,q.dt),e=this.add(p.z,p.z);
    const f=this.sub(c,a),g=this.sub(e,d),h=this.add(e,d),j=this.add(c,a);
    return {x:this.mul(f,g),y:this.mul(h,j),z:this.mul(g,h),t:this.mul(f,j)};
  }
  fixedMul(points,keyIndex,scalarBits){
    const b=this.b;let out=this.pointConstant(ED_I),scaled=points;
    const indexBits=b.bits(keyIndex,Math.ceil(Math.log2(points.length))||1);
    b.eq(b.lt(keyIndex,points.length,indexBits.length+1),1,'signature registry index');
    const tables=tablesFor(points,Math.ceil(scalarBits.length/8),indexBits.length);
    for(let at=0;at<scalarBits.length;at+=8){
      const selector=scalarBits.slice(at,at+8);while(selector.length<8)selector.push(b.c(0));
      // The index is the high part: digit + 256 * keyIndex. Padded key
      // entries are identities; the independent range check excludes them.
      const table=tables[at/8];
      const choose=values=>{
        for(const bit of [...selector,...indexBits]){const next=[];for(let i=0;i<values.length;i+=2)next.push(b.select(bit,values[i+1],values[i]));values=next;}
        return values[0];
      };
      const selected={};for(const coordinate of at===0?['x','y','t']:['minus','plus','dt']){
        const parts=[0,1,2].map(i=>choose(table.map(p=>b.c(limbs(p[coordinate])[i]))));
        selected[coordinate]={v:parts.reduce((n,x,i)=>n+(x.value<<BigInt(i*85)),0n),l:parts,constant:false};
      }
      out=at===0?{...selected,z:this.constant(1n)}:this.mixedAdd(out,selected);
    }
    return out;
  }
  assertPointEqual(p,q){this.equal(this.mul(p.x,q.z),this.mul(q.x,p.z),'Ed25519 signature X');this.equal(this.mul(p.y,q.z),this.mul(q.y,p.z),'Ed25519 signature Y');}
}
function reduceChallenge(b,digest){
  const bits=digest.flat(),value=bits.reduce((n,x,i)=>n+(x.value<<BigInt(i)),0n),rem=value%ED_L,quotient=value/ED_L;
  const rb=b.bits(b.wire(rem),253);b.eq(b.lessConstant(rb,ED_L),1,'challenge scalar canonical');
  const q=Array.from({length:5},(_,i)=>b.wire((quotient>>BigInt(64*i))&((1n<<64n)-1n)));q.forEach((x,i)=>b.bits(x,i===4?5:64));
  const l=Array.from({length:4},(_,i)=>(ED_L>>BigInt(64*i))&((1n<<64n)-1n)),r=Array.from({length:4},(_,i)=>b.pack(rb.slice(i*64,(i+1)*64)));
  const words=Array.from({length:8},(_,i)=>b.pack(bits.slice(i*64,(i+1)*64)));let carry=b.c(0);
  for(let k=0;k<9;k++){
    const terms=[carry];for(let i=0;i<5;i++)if(k-i>=0&&k-i<4)terms.push(b.scale(q[i],l[k-i]));if(k<4)terms.push(r[k]);
    const sum=b.add(...terms),word=words[k]??b.c(0),next=b.wire((sum.value-word.value)/(1n<<64n));b.bits(next,68);
    b.eq(sum,b.add(word,b.scale(next,1n<<64n)),'SHA-512 challenge reduction');carry=next;
  }
  b.eq(carry,0);return rb;
}
export function verifySignatureCircuit(b,{publicKeys,keyIndex,message,signature,enabled=b.c(1)}){
  if(signature.length!==64)throw Error('Wrong signature witness shape');
  const f=new EdField(b),points=publicKeys.map(validateEdKey),publicBytes=[];
  for(let i=0;i<32;i++){
    const v=b.add(...publicKeys.map((pk,j)=>b.scale(b.equal(keyIndex,j),pk[i])));publicBytes.push(b.bits(v,8));
  }
  const rawRBits=signature.slice(0,32).flat(),sBits=signature.slice(32).flat();
  for(let i=253;i<256;i++)b.eq(sBits[i],0,'Ed25519 S high bits');
  b.eq(b.lessConstant(sBits.slice(0,253),ED_L),1,'Ed25519 S canonical');
  let r;try{r=edDecode(digestBytes(signature.slice(0,32)));}catch{r={x:0n,y:0n,z:1n,t:0n};}
  const x=f.allocate(r.x),y=f.inputFromBits(rawRBits.slice(0,255));
  b.eq(x.bits[0][0],rawRBits[255],'Ed25519 compressed sign');
  b.eq(b.mul(b.isZero(b.add(...x.l)),rawRBits[255]),0,'Ed25519 negative zero');
  const xx=f.mul(x,x),yy=f.mul(y,y);f.equal(f.sub(yy,xx),f.add(f.constant(1n),f.mul(f.constant(ED_D),f.mul(xx,yy))),'Ed25519 R on curve');
  const R={x,y,z:f.constant(1n),t:f.mul(x,y)};
  const challenge=reduceChallenge(b,sha512(b,[...signature.slice(0,32),...publicBytes,...message]));
  const left=f.fixedMul([ED_G],b.c(0),sBits.slice(0,253)),right=f.pointAdd(R,f.fixedMul(points,keyIndex,challenge));
  // Disabled signature slots must use a separately supplied valid canonical
  // dummy signature for the fixed dummy message; no signature equation or
  // group check is switched off here. enabled is accounted by the caller's
  // authenticated-message selection, never used as an acceptance oracle.
  b.bit(enabled);f.assertPointEqual(left,right);
  return {field:f};
}
