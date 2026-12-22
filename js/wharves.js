import { Kit, lantern, basket } from './arch.js';
import { WATER_Y } from './layout.js';
import { RNG, TAU, lerp, mulc } from './util.js';

const OAK = [0.72, 0.61, 0.49], WET = [0.42, 0.39, 0.32];
const HEMP = [1.13, 0.93, 0.63], BAMBOO = [1.35, 1.06, 0.67];
const CORD = [0.38, 0.30, 0.20];

function rope(builder, from, to, sag, radius, tint = HEMP) {
  const points = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    points.push([lerp(from[0], to[0], t), lerp(from[1], to[1], t) - 4*sag*t*(1-t),
      lerp(from[2], to[2], t), radius]);
  }
  builder.tube(points, 5, tint);
}

function coil(K, x, z) {
  const turns = [];
  for (let i = 0; i <= 96; i++) {
    const t = i / 96, a = TAU*5*t, r = 0.16 + 0.23*t;
    turns.push([x + r*Math.cos(a), 0.031 + 0.009*Math.sin(a*2), z + r*Math.sin(a)*0.82, 0.025]);
  }
  K.mat.tube(turns, 5, HEMP);
  rope(K.mat, turns.at(-1), [x+0.86,0.035,z+0.32], 0.008, 0.024);
}

function grainBale(K, x, y, z, angle) {
  Kit.push(K, x, y, z, angle);
  const straw = [0.99, 0.83, 0.58];
  const bale = (t, a, radius = 1) => {
    const r = radius*(0.84 + 0.16*Math.sin(Math.PI*t));
    return [t*1.08-0.54, 0.245 + r*0.25*Math.cos(a), r*0.30*Math.sin(a)];
  };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 12; j++) {
    const t = i/4, u = (i+1)/4, a = TAU*j/12, b = TAU*(j+1)/12;
    K.mat.quad(bale(t,a), bale(t,b), bale(u,b), bale(u,a), straw, [t, j/6, u, (j+1)/6]);
    if (!i) K.mat.tri([-0.54,0.245,0], bale(0,b), bale(0,a), mulc(straw,0.8));
    if (i === 3) K.mat.tri([0.54,0.245,0], bale(1,a), bale(1,b), mulc(straw,0.8));
  }
  for (const t of [0.18,0.22,0.78,0.82]) {
    const band = Array.from({length: 17}, (_,i) => [...bale(t,i*TAU/16,1.008), 0.014]);
    K.mat.tube(band, 5, CORD);
  }
  Kit.pop(K);
}

function grainLanding(K, block) {
  // Twin sheer legs and backstays carry the head block over the outer edge.
  const hx = 1.75, hy = 5.45, hz = 1.95;
  for (const side of [-1,1]) {
    const foot = [hx + side*1.54,0,0.45], head = [hx + side*0.18,hy,hz];
    K.wood.cyl(foot, head, 0.15,0.10,10,OAK,true);
    block(foot[0], foot[2], 0.18, 0.18, 4.9);
    rope(K.mat, head, [hx+side*1.88,0.18,-1.25], 0.11, 0.031);
  }
  K.wood.cyl([hx-0.46,hy-0.13,hz],[hx+0.46,hy-0.13,hz],0.11,0.11,10,BAMBOO,true);
  for (const side of [-1,1]) {
    K.wood.cyl([hx+side*0.11,hy-0.38,hz],[hx+side*0.19,hy-0.38,hz],0.21,0.18,12,OAK,true);
    K.wood.beam([hx+side*0.15,hy-0.38,hz],[hx+side*0.17,hy-0.08,hz],0.08,0.10,OAK);
  }
  K.wood.cyl([hx-0.10,hy-0.38,hz],[hx+0.10,hy-0.38,hz],0.18,0.18,16,HEMP,true);
  rope(K.mat, [hx,hy-0.30,hz-0.17], [hx,0.99,-0.87], 0.06,0.025);
  rope(K.mat, [hx,hy-0.36,hz+0.18], [hx,1.53,hz+0.18], 0,0.028);
  for (const side of [-1,1]) {
    rope(K.mat, [hx,1.53,hz+0.18], [hx+side*0.34,0.78,hz+0.18], 0,0.023);
    K.wood.box(hx+side*0.66,0,-0.87,0.14,1.04,0.21,OAK);
  }
  grainBale(K,hx,0.55,hz+0.18,0);
  K.wood.cyl([hx-0.85,0.95,-0.87],[hx+0.93,0.95,-0.87],0.078,0.078,10,OAK,true);
  K.wood.cyl([hx-0.44,0.95,-0.87],[hx+0.44,0.95,-0.87],0.17,0.17,12,BAMBOO,true);
  for (let i = -6; i <= 6; i++) K.mat.cyl([hx+i*0.056,0.95,-0.87],[hx+i*0.056+0.038,0.95,-0.87],0.184,0.184,12,HEMP);
  K.wood.beam([hx+0.90,0.95,-0.87],[hx+0.90,1.30,-0.66],0.065,0.075,OAK);
  K.wood.cyl([hx+0.89,1.30,-0.66],[hx+1.18,1.30,-0.66],0.043,0.043,8,BAMBOO,true);
  block(hx,-0.87,0.82,0.22,1.15);
  for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 4-layer; i++)
    for (let j = 0; j < 2; j++) grainBale(K,-5.15 + i*1.1 + layer*0.53,layer*0.45,0.3+j*0.65,0.035*Math.sin(i*7+j));
  block(-3.50,0.63,2.24,0.66,1.35);
}

function fishingLanding(K, block) {
  const left = -4.75, right = -0.65;
  for (const x of [left,right]) {
    K.wood.cyl([x,-0.15,1.2],[x,2.92,1.2],0.074,0.046,8,BAMBOO,true);
    block(x,1.2,0.09,0.09,2.92);
  }
  const net = (u,v) => [lerp(left,right,u), 2.78 - 0.48*Math.sin(Math.PI*u)
    - v*(1.69 + 0.18*Math.sin(Math.PI*u)), 1.20 + 0.18*Math.sin(Math.PI*u)*Math.sin(Math.PI*v) + 0.075*Math.sin(u*25)*v];
  rope(K.mat, net(0,0), net(1,0), 0.48,0.018);
  // Two continuous families of diagonal twine, clipped to the hanging panel.
  const D = Kit.detail(K);
  for (const sign of [-1,1]) for (let i = -12; i <= 33; i++) {
    const origin = i / 22, delta = sign*0.45;
    const a = Math.max(0, Math.min(-origin/delta, (1-origin)/delta));
    const b = Math.min(1, Math.max(-origin/delta, (1-origin)/delta));
    if (b-a < 0.015) continue;
    const points = Array.from({length:9}, (_,j) => {
      const v = lerp(a,b,j/8); return [...net(origin+delta*v, v),0.009];
    });
    D.mat.tube(points, 4, CORD);
  }
  for (let i = 0; i <= 12; i++) {
    const [x,y,z] = net(i/12,0);
    K.wood.sphere(x,y,z,0.048,8,5,BAMBOO,0.84,1.34);
  }
  for (const [x,z,r] of [[1.3,0.90,0.38],[2.03,0.55,0.31],[1.77,-0.10,0.29]]) {
    basket(K,x,0,z,r,r*1.7);
    for (let i = 0; i < 3; i++) K.mat.lathe(x,i*r*0.44+0.13,z,[[r*0.97,0],[r*1.01,0.023]],16,HEMP);
  }
  block(1.66,0.47,0.76,0.65,0.62);
}

export function buildWharves(kit, plan, ctx) {
  for (const site of [{x:-29,z:-11,side:1,half:5.4,grain:false}, {x:98,z:-22,side:-1,half:6,grain:true}]) {
    const line = plan.riverLine, a = line.at(line.nearest(site.x,site.z).s);
    const fx = a.dz*site.side, fz = -a.dx*site.side; // local +z points out over the river
    const cx = a.x - fx*a.w/2, cz = a.z - fz*a.w/2;
    const ry = Math.atan2(fx,fz);
    const at = (x,z) => [cx + fz*x + fx*z, cz - fx*x + fz*z];
    const bankHeight = ctx.heightAt(...at(0,-2.65));
    const deckY = Math.max(bankHeight+0.12, WATER_Y+1.18);
    const K = kit.at(cx,cz), rng = new RNG(site.grain ? 310 : 218);
    const block = (x,z,hw,hd,h) => {
      const [wx,wz] = at(x,z);
      ctx.solids.push({x:wx,z:wz,hw,hd,ry,y0:deckY,y1:deckY+h,kind:'prop'});
    };
    Kit.push(K,cx,deckY,cz,ry);
    const n = Math.ceil(site.half*2/0.28), width = site.half*2/n;
    for (let i = 0; i < n; i++) K.wood.box(-site.half+(i+0.5)*width,-0.14,0.1,width-0.009,0.14,3.85+rng.range(-0.04,0.04),mulc(OAK,rng.range(0.94,1.12)));
    for (const z of [-1.52,1.66]) {
      K.wood.box(0,-0.40,z,site.half*2+0.18,0.28,0.19,OAK);
      for (let i = 0; i <= 4; i++) {
        const x = site.half*(i/2-1)*0.95, h = i%2 === 0 && z>0 ? 0.48 : -0.12;
        K.wood.cyl([x,WATER_Y-deckY-1.5,z],[x,h,z],0.14,0.13,10,WET,true);
        if (h>0) {
          const top = Array.from({length:25},(_,j) => [x+0.14*Math.cos(j*TAU/8),0.21+0.12*j/24,z+0.14*Math.sin(j*TAU/8),0.024]);
          K.mat.tube(top,5,HEMP);
          block(x,z,0.14,0.14,h);
        }
        if (i<4 && z>0) K.wood.beam([x,-0.93,z],[x+site.half*0.47,-0.35,z],0.13,0.16,OAK);
      }
    }
    const [dx,dz] = at(0,0.1);
    ctx.solids.push({x:dx,z:dz,hw:site.half,hd:1.93,ry,y0:deckY-0.24,y1:deckY,kind:'deck'});
    // A short apron bridges the uneven bank, including at the softer grain quay.
    const start = -3.65, end = -1.72, h0 = ctx.heightAt(...at(0,start)) - deckY + 0.04;
    for (let i = -4; i <= 4; i++) K.wood.beam([i*0.26,h0-0.04,start],[i*0.26,-0.04,end],0.25,0.08,OAK);
    const [rx,rz] = at(0,(start+end)/2);
    ctx.solids.push({x:rx,z:rz,hw:1.18,hd:(end-start)/2,ry,y0:deckY+Math.min(h0,0)-0.2,
      top:(_,lz)=>deckY+lerp(h0,0,lz/(end-start)+0.5),kind:'deck'});
    if (site.grain) grainLanding(K,block); else fishingLanding(K,block);
    coil(K,site.half-1.2,0.92);
    const poleX = site.half-0.43;
    K.wood.cyl([poleX,-0.1,1.68],[poleX,2.85,1.68],0.076,0.052,9,OAK,true);
    K.wood.beam([poleX,2.76,1.68],[poleX-0.72,2.76,1.68],0.07,0.08,BAMBOO);
    K.wood.beam([poleX,2.26,1.68],[poleX-0.53,2.76,1.68],0.048,0.055,OAK);
    lantern(K,poleX-0.64,2.22,1.68,[1,0.63,0.30],0.22,0.27);
    block(poleX,1.68,0.09,0.09,2.85);
    Kit.pop(K);
  }
}

// Muddy, unpiled shores carry small broken runs of reeds and flood-rounded
// stones. Keep the constructed quay faces and the towpaths clear.
export function buildBankPlants(kit, plan, ctx) {
  const rng = new RNG(1203);
  for (const line of [plan.riverLine,plan.streams[0].line]) {
    for (let s=8; s<line.length-5; s+=rng.range(4,10)) {
      const a=line.at(s), side=rng.sign(), offset=side*(a.w/2+rng.range(0.15,1.65));
      const x=a.x-a.dz*offset, z=a.z+a.dx*offset;
      if (plan.revetted(x,z) || plan.roadF.sample(x,z)<1.5 || Math.hypot(x-98,z+22)<8) continue;
      const y=ctx.heightAt(x,z);
      if (y<WATER_Y-0.55 || y>WATER_Y+1.25) continue;
      const K=kit.at(x,z);
      Kit.push(K,x,y,z,0);
      const clumps = rng.int(4,8);
      for (let i=0; i<clumps; i++) {
        const xx=rng.range(-1.45,1.45), zz=rng.range(-0.6,0.6), by=ctx.heightAt(x+xx,z+zz)-y-0.045;
        const h=rng.range(0.35,0.89), a=rng.range(0,TAU), dx=Math.cos(a), dz=Math.sin(a);
        if (i%3===0) {
          const tip=[xx+dx*0.14,by+h+0.18,zz+dz*0.14];
          K.mat.cyl([xx,by,zz],tip,0.012,0.006,5,[0.57,0.55,0.31]);
          K.mat.cyl([tip[0]-dx*0.02,tip[1]-0.14,tip[2]-dz*0.02],tip,0.019,0.016,6,[0.59,0.42,0.26],true);
        }
        for (let j=0; j<7; j++) {
          const angle=a+j*2.40, cx=Math.cos(angle), cz=Math.sin(angle);
          const len=h*rng.range(0.63,1.12), w=rng.range(0.012,0.030), bend=rng.range(0.23,0.54);
          const color=rng.pick([[0.26,0.41,0.19],[0.41,0.49,0.20],[0.59,0.57,0.31]]);
          const pt=(t,side)=>[xx+cx*t*t*bend-cz*w*side*(1-t*t),by+len*(t-0.46*t*t*t),zz+cz*t*t*bend+cx*w*side*(1-t*t)];
          for (let k=0; k<3; k++) K.mat.quad(pt(k/3,-1),pt(k/3,1),pt((k+1)/3,1),pt((k+1)/3,-1),color);
        }
      }
      const rock=Kit.detail(K);
      for (let i=0; i<6; i++) {
        const xx=rng.range(-1.8,1.8), zz=rng.range(-0.85,0.85), by=ctx.heightAt(x+xx,z+zz)-y;
        const r=rng.range(0.055,0.21);
        rock.dark.sphere(xx,by,zz,r,8,5,[0.16,0.17,0.13],rng.range(0.40,0.68),rng.range(0.8,1.4));
      }
      Kit.pop(K);
    }
  }
}
