import * as THREE from './three.js';
import { RNG, smoothstep } from './util.js';
import { WATER_Y } from './layout.js';

// One instanced pass for near-bank air, steam above hot food, and lantern
// haloes. World-space origins also project correctly in the river's mirror.
export class RiverAir {
  constructor(scene, plan, steam, lamps, cloudField) {
    const pos = [], shape = [], rng = new RNG(417);
    const add = (x,y,z,w,h,kind) => { pos.push(x,y,z); shape.push(w,h,kind,rng.next()); };
    const river = plan.riverLine;
    for (let d=8; d<river.length; d+=rng.range(12,24)) {
      const a=river.at(d), bank=a.w*rng.range(-0.34,0.34);
      add(a.x-a.dz*bank,WATER_Y+rng.range(1.0,1.9),a.z+a.dx*bank,rng.range(12,23),rng.range(2.6,4.7),0);
    }
    for (const p of steam) for (let i=0; i<3; i++) add(p.x,p.y,p.z,0.32,0.6,1);
    for (const l of lamps) if (l.radius>=0.14) add(l.x,l.y,l.z,l.radius*9,l.radius*9,2);
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1));
    g.setAttribute('source',new THREE.InstancedBufferAttribute(new Float32Array(pos),3));
    g.setAttribute('shape',new THREE.InstancedBufferAttribute(new Float32Array(shape),4));
    g.instanceCount=pos.length/3;
    const uniforms = this.uniforms = {
      field:{value:cloudField}, time:{value:0}, mist:{value:0}, steam:{value:0}, glow:{value:0},
      lightDir:{value:new THREE.Vector3()}, airColor:{value:new THREE.Color()}, sunColor:{value:new THREE.Color()},
      reach:{value:190}
    };
    const mat = new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
      vertexShader:`
        attribute vec3 source; attribute vec4 shape;
        uniform float time, mist, steam, glow, reach;
        uniform vec3 lightDir;
        varying vec2 vUV; varying float vKind, vSeed, vAlpha, vLight;
        void main() {
          vUV=uv; vKind=shape.z; vSeed=shape.w;
          vec3 center=source; vec2 size=shape.xy;
          float dist=length(cameraPosition-source);
          if (shape.z<0.5) {
            center.x+=sin(time*0.052+vSeed*46.0)*2.0;
            vAlpha=mist*smoothstep(13.0,39.0,dist)*(1.0-smoothstep(reach*0.6,reach,dist));
          } else if (shape.z<1.5) {
            float age=fract(time*0.28+vSeed);
            center+=vec3(age*age*0.32+sin(age*6.0+vSeed*18.0)*age*0.09,0.04+age*0.95,age*age*0.10);
            size*=0.29+age*1.4;
            vAlpha=steam*sin(3.14159*age)*(1.0-smoothstep(13.0,36.0,dist));
          } else {
            vAlpha=glow*(1.0-smoothstep(42.0,95.0,dist));
          }
          vLight=pow(max(dot(normalize(center-cameraPosition),lightDir),0.0),3.0);
          vec4 mv=viewMatrix*vec4(center,1.0);
          mv.xy+=position.xy*size;
          gl_Position=projectionMatrix*mv;
          if (vAlpha<0.002) gl_Position=vec4(2.0,2.0,2.0,1.0);
        }`,
      fragmentShader:`
        uniform sampler2D field; uniform float time; uniform vec3 airColor,sunColor;
        varying vec2 vUV; varying float vKind,vSeed,vAlpha,vLight;
        void main(){
          vec2 disk=vUV*2.0-1.0; float r=dot(disk,disk);
          if (r>=1.0) discard;
          vec3 col; float alpha;
          if (vKind>1.5) {
            col=vec3(1.7,0.56,0.14);
            alpha=vAlpha*(exp(-r*10.0)*0.25+exp(-r*2.5)*0.035)*(1.0-r);
          } else {
            vec2 uv=vUV*vec2(0.92,0.53)+vSeed+vec2(-time*0.004,time*0.001);
            float f=texture2D(field,uv).r+0.30*texture2D(field,uv*2.7).r;
            alpha=vAlpha*(1.0-r)*(1.0-r)*smoothstep(0.29,0.88,f);
            col=mix(airColor,sunColor,vLight*0.8);
          }
          gl_FragColor=vec4(col,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    const mesh=new THREE.Mesh(g,mat); mesh.frustumCulled=false; mesh.renderOrder=2; scene.add(mesh);
  }
  update(t,day,quality) {
    const u=this.uniforms; u.time.value=t;
    const morning=(1-smoothstep(7.8,10.5,day.hours))*smoothstep(4.1,6,day.hours);
    u.mist.value=(0.020*day.day + 0.095*morning + 0.05*day.gold)*(quality ? 1 : 0.72);
    u.steam.value=0.48*day.presence('eat'); u.glow.value=day.uGlow.value;
    u.lightDir.value.copy(day.sun); u.airColor.value.copy(day.fog).multiplyScalar(0.91);
    u.sunColor.value.copy(day.lightCol).multiplyScalar(0.90);
    u.reach.value=quality ? 190 : 100;
  }
}
