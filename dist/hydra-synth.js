var HydraEffects = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.js
  var index_exports = {};
  __export(index_exports, {
    DEFAULT_CDN: () => DEFAULT_CDN,
    HYDRA_NAMESPACE: () => HYDRA_NAMESPACE,
    getEngine: () => getEngine,
    loadEngine: () => loadEngine,
    loadHydraEffects: () => loadHydraEffects,
    registerHydraEffects: () => registerHydraEffects
  });

  // src/glsl/glsl-functions.js
  var glsl_functions_default = () => [
    {
      name: "noise",
      type: "src",
      inputs: [
        {
          type: "float",
          name: "scale",
          default: 10
        },
        {
          type: "float",
          name: "offset",
          default: 0.1
        }
      ],
      glsl: `   return vec4(vec3(_noise(vec3(_st*scale, offset*time))), 1.0);`
    },
    {
      name: "voronoi",
      type: "src",
      inputs: [
        {
          type: "float",
          name: "scale",
          default: 5
        },
        {
          type: "float",
          name: "speed",
          default: 0.3
        },
        {
          type: "float",
          name: "blending",
          default: 0.3
        }
      ],
      glsl: `   vec3 color = vec3(.0);
   // Scale
   _st *= scale;
   // Tile the space
   vec2 i_st = floor(_st);
   vec2 f_st = fract(_st);
   float m_dist = 10.;  // minimun distance
   vec2 m_point;        // minimum point
   for (int j=-1; j<=1; j++ ) {
   for (int i=-1; i<=1; i++ ) {
   vec2 neighbor = vec2(float(i),float(j));
   vec2 p = i_st + neighbor;
   vec2 point = fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);
   point = 0.5 + 0.5*sin(time*speed + 6.2831*point);
   vec2 diff = neighbor + point - f_st;
   float dist = length(diff);
   if( dist < m_dist ) {
   m_dist = dist;
   m_point = point;
   }
   }
   }
   // Assign a color using the closest point position
   color += dot(m_point,vec2(.3,.6));
   color *= 1.0 - blending*m_dist;
   return vec4(color, 1.0);`
    },
    {
      name: "osc",
      type: "src",
      inputs: [
        {
          type: "float",
          name: "frequency",
          default: 60
        },
        {
          type: "float",
          name: "sync",
          default: 0.1
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   vec2 st = _st;
   float r = sin((st.x-offset/frequency+time*sync)*frequency)*0.5  + 0.5;
   float g = sin((st.x+time*sync)*frequency)*0.5 + 0.5;
   float b = sin((st.x+offset/frequency+time*sync)*frequency)*0.5  + 0.5;
   return vec4(r, g, b, 1.0);`
    },
    {
      name: "shape",
      type: "src",
      inputs: [
        {
          type: "float",
          name: "sides",
          default: 3
        },
        {
          type: "float",
          name: "radius",
          default: 0.3
        },
        {
          type: "float",
          name: "smoothing",
          default: 0.01
        }
      ],
      glsl: `   vec2 st = _st * 2. - 1.;
   // Angle and radius from the current pixel
   float a = atan(st.x,st.y)+3.1416;
   float r = (2.*3.1416)/sides;
   float d = cos(floor(.5+a/r)*r-a)*length(st);
   // Zero smoothing is a hard edge, as in the upstream polygon fix: the
   // mask is zero at d == radius. smoothstep() with equal edges is
   // undefined, and the epsilon ramp is only its near-edge stand-in.
   float m = float(d < radius);
   if (smoothing > 0.0) {
     m = 1.0 - smoothstep(radius,radius + smoothing + 0.0000001,d);
   }
   return vec4(vec3(m), 1.0);`
    },
    {
      name: "gradient",
      type: "src",
      inputs: [
        {
          type: "float",
          name: "speed",
          default: 0
        }
      ],
      glsl: `   return vec4(_st, sin(time*speed), 1.0);`
    },
    {
      name: "src",
      type: "src",
      inputs: [
        {
          type: "sampler2D",
          name: "tex",
          default: NaN
        }
      ],
      glsl: `   //  vec2 uv = gl_FragCoord.xy/vec2(1280., 720.);
   return texture2D(tex, fract(_st));`
    },
    {
      name: "solid",
      type: "src",
      inputs: [
        {
          type: "float",
          name: "r",
          default: 0
        },
        {
          type: "float",
          name: "g",
          default: 0
        },
        {
          type: "float",
          name: "b",
          default: 0
        },
        {
          type: "float",
          name: "a",
          default: 1
        }
      ],
      glsl: `   return vec4(r, g, b, a);`
    },
    {
      name: "rotate",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "angle",
          default: 10
        },
        {
          type: "float",
          name: "speed",
          default: 0
        }
      ],
      glsl: `   vec2 xy = _st - vec2(0.5);
   float ang = angle + speed *time;
   xy = mat2(cos(ang),-sin(ang), sin(ang),cos(ang))*xy;
   xy += 0.5;
   return xy;`
    },
    {
      name: "scale",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1.5
        },
        {
          type: "float",
          name: "xMult",
          default: 1
        },
        {
          type: "float",
          name: "yMult",
          default: 1
        },
        {
          type: "float",
          name: "offsetX",
          default: 0.5
        },
        {
          type: "float",
          name: "offsetY",
          default: 0.5
        }
      ],
      glsl: `   vec2 xy = _st - vec2(offsetX, offsetY);
   xy*=(1.0/vec2(amount*xMult, amount*yMult));
   xy+=vec2(offsetX, offsetY);
   return xy;
   `
    },
    {
      name: "pixelate",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "pixelX",
          default: 20
        },
        {
          type: "float",
          name: "pixelY",
          default: 20
        }
      ],
      glsl: `   vec2 xy = vec2(pixelX, pixelY);
   return (floor(_st * xy) + 0.5)/xy;`
    },
    {
      name: "posterize",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "bins",
          default: 3
        },
        {
          type: "float",
          name: "gamma",
          default: 0.6
        }
      ],
      glsl: `   vec4 c2 = pow(_c0, vec4(gamma));
   c2 *= vec4(bins);
   c2 = floor(c2);
   c2/= vec4(bins);
   c2 = pow(c2, vec4(1.0/gamma));
   return vec4(c2.xyz, _c0.a);`
    },
    {
      name: "shift",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "r",
          default: 0.5
        },
        {
          type: "float",
          name: "g",
          default: 0
        },
        {
          type: "float",
          name: "b",
          default: 0
        },
        {
          type: "float",
          name: "a",
          default: 0
        }
      ],
      glsl: `   vec4 c2 = vec4(_c0);
   c2.r += fract(r);
   c2.g += fract(g);
   c2.b += fract(b);
   c2.a += fract(a);
   return vec4(c2.rgba);`
    },
    {
      name: "repeat",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "repeatX",
          default: 3
        },
        {
          type: "float",
          name: "repeatY",
          default: 3
        },
        {
          type: "float",
          name: "offsetX",
          default: 0
        },
        {
          type: "float",
          name: "offsetY",
          default: 0
        }
      ],
      glsl: `   vec2 st = _st * vec2(repeatX, repeatY);
   st.x += step(1., mod(st.y,2.0)) * offsetX;
   st.y += step(1., mod(st.x,2.0)) * offsetY;
   return fract(st);`
    },
    {
      name: "modulateRepeat",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "repeatX",
          default: 3
        },
        {
          type: "float",
          name: "repeatY",
          default: 3
        },
        {
          type: "float",
          name: "offsetX",
          default: 0.5
        },
        {
          type: "float",
          name: "offsetY",
          default: 0.5
        }
      ],
      glsl: `   vec2 st = _st * vec2(repeatX, repeatY);
   st.x += step(1., mod(st.y,2.0)) + _c0.r * offsetX;
   st.y += step(1., mod(st.x,2.0)) + _c0.g * offsetY;
   return fract(st);`
    },
    {
      name: "repeatX",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "reps",
          default: 3
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   vec2 st = _st * vec2(reps, 1.0);
   //  float f =  mod(_st.y,2.0);
   st.y += step(1., mod(st.x,2.0))* offset;
   return fract(st);`
    },
    {
      name: "modulateRepeatX",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "reps",
          default: 3
        },
        {
          type: "float",
          name: "offset",
          default: 0.5
        }
      ],
      glsl: `   vec2 st = _st * vec2(reps, 1.0);
   //  float f =  mod(_st.y,2.0);
   st.y += step(1., mod(st.x,2.0)) + _c0.r * offset;
   return fract(st);`
    },
    {
      name: "repeatY",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "reps",
          default: 3
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   vec2 st = _st * vec2(1.0, reps);
   //  float f =  mod(_st.y,2.0);
   st.x += step(1., mod(st.y,2.0))* offset;
   return fract(st);`
    },
    {
      name: "modulateRepeatY",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "reps",
          default: 3
        },
        {
          type: "float",
          name: "offset",
          default: 0.5
        }
      ],
      glsl: `   vec2 st = _st * vec2(reps, 1.0);
   //  float f =  mod(_st.y,2.0);
   st.x += step(1., mod(st.y,2.0)) + _c0.r * offset;
   return fract(st);`
    },
    {
      name: "kaleid",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "nSides",
          default: 4
        }
      ],
      glsl: `   vec2 st = _st;
   st -= 0.5;
   float r = length(st);
   float a = atan(st.y, st.x);
   float pi = 2.*3.1416;
   a = mod(a,pi/nSides);
   a = abs(a-pi/nSides/2.);
   return r*vec2(cos(a), sin(a));`
    },
    {
      name: "modulateKaleid",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "nSides",
          default: 4
        }
      ],
      glsl: `   vec2 st = _st - 0.5;
   float r = length(st);
   float a = atan(st.y, st.x);
   float pi = 2.*3.1416;
   a = mod(a,pi/nSides);
   a = abs(a-pi/nSides/2.);
   return (_c0.r+r)*vec2(cos(a), sin(a));`
    },
    {
      name: "scroll",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "scrollX",
          default: 0.5
        },
        {
          type: "float",
          name: "scrollY",
          default: 0.5
        },
        {
          type: "float",
          name: "speedX",
          default: 0
        },
        {
          type: "float",
          name: "speedY",
          default: 0
        }
      ],
      glsl: `
   _st.x += scrollX + time*speedX;
   _st.y += scrollY + time*speedY;
   return fract(_st);`
    },
    {
      name: "scrollX",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "scrollX",
          default: 0.5
        },
        {
          type: "float",
          name: "speed",
          default: 0
        }
      ],
      glsl: `   _st.x += scrollX + time*speed;
   return fract(_st);`
    },
    {
      name: "modulateScrollX",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "scrollX",
          default: 0.5
        },
        {
          type: "float",
          name: "speed",
          default: 0
        }
      ],
      glsl: `   _st.x += _c0.r*scrollX + time*speed;
   return fract(_st);`
    },
    {
      name: "scrollY",
      type: "coord",
      inputs: [
        {
          type: "float",
          name: "scrollY",
          default: 0.5
        },
        {
          type: "float",
          name: "speed",
          default: 0
        }
      ],
      glsl: `   _st.y += scrollY + time*speed;
   return fract(_st);`
    },
    {
      name: "modulateScrollY",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "scrollY",
          default: 0.5
        },
        {
          type: "float",
          name: "speed",
          default: 0
        }
      ],
      glsl: `   _st.y += _c0.r*scrollY + time*speed;
   return fract(_st);`
    },
    {
      name: "add",
      type: "combine",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1
        }
      ],
      glsl: `   return (_c0+_c1)*amount + _c0*(1.0-amount);`
    },
    {
      name: "sub",
      type: "combine",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1
        }
      ],
      glsl: `   return (_c0-_c1)*amount + _c0*(1.0-amount);`
    },
    {
      name: "layer",
      type: "combine",
      inputs: [],
      glsl: `   return vec4(mix(_c0.rgb, _c1.rgb, _c1.a), clamp(_c0.a + _c1.a, 0.0, 1.0));`
    },
    {
      name: "blend",
      type: "combine",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 0.5
        }
      ],
      glsl: `   return _c0*(1.0-amount)+_c1*amount;`
    },
    {
      name: "mult",
      type: "combine",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1
        }
      ],
      glsl: `   return _c0*(1.0-amount)+(_c0*_c1)*amount;`
    },
    {
      name: "diff",
      type: "combine",
      inputs: [],
      glsl: `   return vec4(abs(_c0.rgb-_c1.rgb), max(_c0.a, _c1.a));`
    },
    {
      name: "modulate",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 0.1
        }
      ],
      glsl: `   //  return fract(st+(_c0.xy-0.5)*amount);
   return _st + _c0.xy*amount;`
    },
    {
      name: "modulateScale",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "multiple",
          default: 1
        },
        {
          type: "float",
          name: "offset",
          default: 1
        }
      ],
      glsl: `   vec2 xy = _st - vec2(0.5);
   xy*=(1.0/vec2(offset + multiple*_c0.r, offset + multiple*_c0.g));
   xy+=vec2(0.5);
   return xy;`
    },
    {
      name: "modulatePixelate",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "multiple",
          default: 10
        },
        {
          type: "float",
          name: "offset",
          default: 3
        }
      ],
      glsl: `   vec2 xy = vec2(offset + _c0.x*multiple, offset + _c0.y*multiple);
   return (floor(_st * xy) + 0.5)/xy;`
    },
    {
      name: "modulateRotate",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "multiple",
          default: 1
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   vec2 xy = _st - vec2(0.5);
   float angle = offset + _c0.x * multiple;
   xy = mat2(cos(angle),-sin(angle), sin(angle),cos(angle))*xy;
   xy += 0.5;
   return xy;`
    },
    {
      name: "modulateHue",
      type: "combineCoord",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1
        }
      ],
      glsl: `   return _st + (vec2(_c0.g - _c0.r, _c0.b - _c0.g) * amount * 1.0/resolution);`
    },
    {
      name: "invert",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1
        }
      ],
      glsl: `   return vec4((1.0-_c0.rgb)*amount + _c0.rgb*(1.0-amount), _c0.a);`
    },
    {
      name: "contrast",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 1.6
        }
      ],
      glsl: `   vec4 c = (_c0-vec4(0.5))*vec4(amount) + vec4(0.5);
   return vec4(c.rgb, _c0.a);`
    },
    {
      name: "brightness",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 0.4
        }
      ],
      glsl: `   return vec4(_c0.rgb + vec3(amount), _c0.a);`
    },
    {
      name: "mask",
      type: "combine",
      inputs: [],
      glsl: `   float a = _luminance(_c1.rgb);
  return vec4(_c0.rgb*a, a*_c0.a);`
    },
    {
      name: "luma",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "threshold",
          default: 0.5
        },
        {
          type: "float",
          name: "tolerance",
          default: 0.1
        }
      ],
      glsl: `   float a = smoothstep(threshold-(tolerance+0.0000001), threshold+(tolerance+0.0000001), _luminance(_c0.rgb));
   return vec4(_c0.rgb*a, a);`
    },
    {
      name: "thresh",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "threshold",
          default: 0.5
        },
        {
          type: "float",
          name: "tolerance",
          default: 0.04
        }
      ],
      glsl: `   return vec4(vec3(smoothstep(threshold-(tolerance+0.0000001), threshold+(tolerance+0.0000001), _luminance(_c0.rgb))), _c0.a);`
    },
    {
      name: "color",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "r",
          default: 1
        },
        {
          type: "float",
          name: "g",
          default: 1
        },
        {
          type: "float",
          name: "b",
          default: 1
        },
        {
          type: "float",
          name: "a",
          default: 1
        }
      ],
      glsl: `   vec4 c = vec4(r, g, b, a);
   vec4 pos = step(0.0, c); // detect whether negative
   // if > 0, return r * _c0
   // if < 0 return (1.0-r) * _c0
   return vec4(mix((1.0-_c0)*abs(c), c*_c0, pos));`
    },
    {
      name: "saturate",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 2
        }
      ],
      glsl: `   const vec3 W = vec3(0.2125, 0.7154, 0.0721);
   vec3 intensity = vec3(dot(_c0.rgb, W));
   return vec4(mix(intensity, _c0.rgb, amount), _c0.a);`
    },
    {
      name: "hue",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "hue",
          default: 0.4
        }
      ],
      glsl: `   vec3 c = _rgbToHsv(_c0.rgb);
   c.r += hue;
   //  c.r = fract(c.r);
   return vec4(_hsvToRgb(c), _c0.a);`
    },
    {
      name: "colorama",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "amount",
          default: 5e-3
        }
      ],
      glsl: `   vec3 c = _rgbToHsv(_c0.rgb);
   c += vec3(amount);
   c = _hsvToRgb(c);
   c = fract(c);
   return vec4(c, _c0.a);`
    },
    {
      name: "prev",
      type: "src",
      inputs: [],
      glsl: `   return texture2D(prevBuffer, fract(_st));`
    },
    {
      name: "sum",
      type: "color",
      inputs: [
        {
          type: "vec4",
          name: "scale",
          default: [1, 1, 1, 1]
        }
      ],
      glsl: `   vec4 v = _c0 * scale;
   return vec4(vec3(v.r + v.g + v.b + v.a), _c0.a);
   }
   float sum(vec2 _st, vec4 scale) { // vec4 is not a typo, because argument type is not overloaded
   vec2 v = _st.xy * scale.xy;
   return v.x + v.y;`
    },
    {
      name: "r",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "scale",
          default: 1
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   return vec4(_c0.r * scale + offset);`
    },
    {
      name: "g",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "scale",
          default: 1
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   return vec4(_c0.g * scale + offset);`
    },
    {
      name: "b",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "scale",
          default: 1
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   return vec4(_c0.b * scale + offset);`
    },
    {
      name: "a",
      type: "color",
      inputs: [
        {
          type: "float",
          name: "scale",
          default: 1
        },
        {
          type: "float",
          name: "offset",
          default: 0
        }
      ],
      glsl: `   return vec4(_c0.a * scale + offset);`
    }
  ];

  // src/glsl/utility-functions.js
  var utility_functions_default = {
    _luminance: {
      type: "util",
      glsl: `float _luminance(vec3 rgb){
      const vec3 W = vec3(0.2125, 0.7154, 0.0721);
      return dot(rgb, W);
    }`
    },
    _noise: {
      type: "util",
      glsl: `
    //	Simplex 3D Noise
    //	by Ian McEwan, Ashima Arts
    vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
  vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}

  float _noise(vec3 v){
    const vec2  C = vec2(1.0/6.0, 1.0/3.0) ;
    const vec4  D = vec4(0.0, 0.5, 1.0, 2.0);

  // First corner
    vec3 i  = floor(v + dot(v, C.yyy) );
    vec3 x0 =   v - i + dot(i, C.xxx) ;

  // Other corners
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min( g.xyz, l.zxy );
    vec3 i2 = max( g.xyz, l.zxy );

    //  x0 = x0 - 0. + 0.0 * C
    vec3 x1 = x0 - i1 + 1.0 * C.xxx;
    vec3 x2 = x0 - i2 + 2.0 * C.xxx;
    vec3 x3 = x0 - 1. + 3.0 * C.xxx;

  // Permutations
    i = mod(i, 289.0 );
    vec4 p = permute( permute( permute(
               i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
             + i.y + vec4(0.0, i1.y, i2.y, 1.0 ))
             + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));

  // Gradients
  // ( N*N points uniformly over a square, mapped onto an octahedron.)
    float n_ = 1.0/7.0; // N=7
    vec3  ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z *ns.z);  //  mod(p,N*N)

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_ );    // mod(j,N)

    vec4 x = x_ *ns.x + ns.yyyy;
    vec4 y = y_ *ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4( x.xy, y.xy );
    vec4 b1 = vec4( x.zw, y.zw );

    vec4 s0 = floor(b0)*2.0 + 1.0;
    vec4 s1 = floor(b1)*2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;

    vec3 p0 = vec3(a0.xy,h.x);
    vec3 p1 = vec3(a0.zw,h.y);
    vec3 p2 = vec3(a1.xy,h.z);
    vec3 p3 = vec3(a1.zw,h.w);

  //Normalise gradients
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

  // Mix final noise value
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1),
                                  dot(p2,x2), dot(p3,x3) ) );
  }
    `
    },
    _rgbToHsv: {
      type: "util",
      glsl: `vec3 _rgbToHsv(vec3 c){
            vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
            vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
            vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));

            float d = q.x - min(q.w, q.y);
            float e = 1.0e-10;
            return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
        }`
    },
    _hsvToRgb: {
      type: "util",
      glsl: `vec3 _hsvToRgb(vec3 c){
        vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
    }`
    }
  };

  // src/engine/index.js
  var DEFAULT_CDN = "https://shaders.noisedeck.app/2.0.0-pre.23";
  var _engineModule = null;
  var _engineCDN = null;
  var _enginePromise = null;
  function cdnMismatchError(activeCdn, requestedCdn) {
    return new Error(
      `loadEngine: already loaded from ${activeCdn}; cannot reload from ${requestedCdn}. The engine is a singleton; use a fresh page to switch.`
    );
  }
  async function loadEngine(cdn = DEFAULT_CDN) {
    if (_engineModule) {
      if (_engineCDN !== cdn) {
        throw cdnMismatchError(_engineCDN, cdn);
      }
      return _engineModule;
    }
    if (_enginePromise) {
      if (_engineCDN !== cdn) {
        throw cdnMismatchError(_engineCDN, cdn);
      }
      return _enginePromise;
    }
    const url = `${cdn}/noisemaker-shaders-core.esm.min.js`;
    _engineCDN = cdn;
    _enginePromise = import(url).then((mod) => {
      _engineModule = mod;
      return mod;
    }).catch((err) => {
      _enginePromise = null;
      _engineCDN = null;
      throw new Error(`Failed to load Noisemaker engine from ${url}: ${err.message}`);
    });
    return _enginePromise;
  }
  function getEngine() {
    if (!_engineModule) {
      throw new Error("Engine not loaded \u2014 await loadEngine() first.");
    }
    return _engineModule;
  }

  // src/engine/hydraGlsl.js
  function isExecutableHydraEffect(effect) {
    return Boolean(effect && effect.name && effect.glsl);
  }
  function hydraGlslBody(effect) {
    let body = effect.glsl.replace(/\btexture2D\s*\(/g, "texture(").replace(/\btextureCube\s*\(/g, "texture(");
    if (effect.name === "src" || effect.name === "prev") {
      body = body.replace(
        /fract\(\s*_st\s*\)/g,
        "fract(vec2(_st.x, 1.0 - _st.y))"
      );
    }
    return body;
  }

  // src/engine/wgslTranslate.js
  var GLSL_TYPE_TO_WGSL = {
    float: "f32",
    int: "i32",
    uint: "u32",
    bool: "bool",
    vec2: "vec2f",
    vec3: "vec3f",
    vec4: "vec4f",
    ivec2: "vec2i",
    ivec3: "vec3i",
    ivec4: "vec4i",
    uvec2: "vec2u",
    uvec3: "vec3u",
    uvec4: "vec4u",
    mat2: "mat2x2f",
    mat3: "mat3x3f",
    mat4: "mat4x4f"
  };
  function glslTypeToWgsl(type) {
    const wgsl = GLSL_TYPE_TO_WGSL[type];
    if (!wgsl) throw new Error(`No WGSL equivalent for GLSL type '${type}'`);
    return wgsl;
  }
  function splitTopLevel(text) {
    const parts = [];
    let depth = 0;
    let current = "";
    for (const ch of text) {
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        parts.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.trim() !== "") parts.push(current);
    return parts.map((part) => part.trim());
  }
  function translateAtan(text) {
    let out = "";
    let i = 0;
    while (i < text.length) {
      const idx = text.indexOf("atan", i);
      if (idx === -1) {
        out += text.slice(i);
        break;
      }
      const before = idx > 0 ? text[idx - 1] : "";
      const after = text[idx + 4];
      if (!/[A-Za-z0-9_]/.test(before) && after === "(" && !text.slice(idx).startsWith("atan2")) {
        let depth = 0;
        let end = -1;
        for (let j = idx + 4; j < text.length; j++) {
          if (text[j] === "(") depth++;
          else if (text[j] === ")") {
            depth--;
            if (depth === 0) {
              end = j;
              break;
            }
          }
        }
        if (end !== -1) {
          const inner = text.slice(idx + 5, end);
          const args = splitTopLevel(inner);
          if (args.length === 2) {
            out += text.slice(i, idx) + "atan2(" + inner + ")";
            i = end + 1;
            continue;
          }
        }
      }
      out += text.slice(i, idx + 4);
      i = idx + 4;
    }
    return out;
  }
  var IDENT = "[A-Za-z_][A-Za-z0-9_]*";
  var OVERLOAD_CALL = /\b(?:min|max|clamp|step|smoothstep)\s*\(/;
  var SCALAR_LITERAL = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
  var UTILITY_WGSL = Object.values(utility_functions_default).map((utility) => translateGlslStatements(utility.glsl, {})).join("\n\n");
  function argVectorWidth(arg, scope) {
    const ctor = arg.match(/\bvec([234])f\s*\(/);
    if (ctor) return Number(ctor[1]);
    const swizzle = arg.match(/\.([xyzwrgba]{2,4})\b/);
    if (swizzle) return swizzle[1].length;
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(arg)) {
      const decls = [...scope.matchAll(new RegExp(`\\bvar\\s+${arg}\\s*:\\s*vec([234])f\\b`, "g"))];
      const last = decls[decls.length - 1];
      if (last) return Number(last[1]);
    }
    return null;
  }
  function splatScalarCalls(text) {
    let out = "";
    let i = 0;
    for (; ; ) {
      const m = OVERLOAD_CALL.exec(text.slice(i));
      if (!m) {
        out += text.slice(i);
        break;
      }
      const start = i + m.index;
      out += text.slice(i, start);
      const open = start + m[0].length - 1;
      let depth = 0;
      let end = -1;
      for (let j = open; j < text.length; j++) {
        if (text[j] === "(") depth++;
        else if (text[j] === ")") {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
      if (end === -1) throw new Error("unbalanced min/max/clamp/step( in GLSL source");
      const args = splitTopLevel(text.slice(open + 1, end));
      const arity = args.map((arg) => argVectorWidth(arg, out + text.slice(i, start))).find(Boolean);
      if (arity && (args.length === 2 || args.length === 3)) {
        for (let n = 0; n < args.length; n++) {
          if (SCALAR_LITERAL.test(args[n])) args[n] = `vec${arity}f(${args[n]})`;
        }
      }
      out += `${m[0]}${args.join(", ")})`;
      i = end + 1;
    }
    return out;
  }
  function splatScalarOverloads(text) {
    const header = /\b(?:void|float|int|vec[234]|mat[234])\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/g;
    const bodies = [];
    let m;
    while (m = header.exec(text)) {
      const open = m.index + m[0].length - 1;
      let depth = 0;
      let end = -1;
      for (let j = open; j < text.length; j++) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
      if (end === -1) break;
      bodies.push([open, end]);
      header.lastIndex = end + 1;
    }
    if (bodies.length === 0) return splatScalarCalls(text);
    let out = "";
    let cursor = 0;
    for (const [open, end] of bodies) {
      out += text.slice(cursor, open + 1);
      out += splatScalarCalls(text.slice(open + 1, end));
      cursor = end;
    }
    out += text.slice(cursor);
    return out;
  }
  var ASSIGNMENT_OP = "(?:\\+=|-=|\\*=|/=|(?<![=!<>])=(?!=))";
  function paramIsMutated(body, name) {
    return new RegExp(`(?<![\\w.])${name}\\b(?:\\.[A-Za-z0-9_]+)*\\s*${ASSIGNMENT_OP}`).test(body);
  }
  function fixMutatedFnParams(text) {
    const header = /\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:->\s*[^{;]*)?\{/g;
    let out = "";
    let cursor = 0;
    let m;
    while (m = header.exec(text)) {
      const open = m.index + m[0].length - 1;
      let depth = 0;
      let end = -1;
      for (let j = open; j < text.length; j++) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
      if (end === -1) break;
      header.lastIndex = end + 1;
      const body = text.slice(open + 1, end);
      const params = splitTopLevel(m[2]).map((param) => param.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/)).filter(Boolean);
      const decls = [];
      const rewritten = params.map((param) => {
        const name = param[1];
        const type = param[2].trim();
        if (paramIsMutated(body, name)) {
          decls.push(`var ${name}: ${type} = ${name}_in;`);
          return `${name}_in: ${type}`;
        }
        return `${name}: ${type}`;
      });
      if (decls.length > 0) {
        const fixedHeader = m[0].replace(m[2], rewritten.join(", "));
        out += text.slice(cursor, m.index) + fixedHeader + "\n" + decls.join("\n") + "\n" + body;
        cursor = end;
      } else {
        out += text.slice(cursor, end);
        cursor = end;
      }
    }
    out += text.slice(cursor);
    return out;
  }
  function translateGlslStatements(glsl, { samplers = {}, uniformNames = [] } = {}) {
    let text = glsl;
    text = text.replace(/^\s*#version.*$/gm, "");
    text = text.replace(/^\s*precision\s+.*$/gm, "");
    text = text.replace(/^\s*uniform\s+.*$/gm, "");
    text = text.replace(/^\s*out\s+vec4\s+\w+\s*;$/gm, "");
    text = text.replace(/\btexture(?:2D)?\s*\(\s*(\w+)\s*,/g, (m, tex) => {
      const sampler = samplers[tex];
      if (!sampler) throw new Error(`texture('${tex}') has no known WGSL sampler binding`);
      return `textureSample(${tex}, ${sampler},`;
    });
    {
      let out = "";
      let i = 0;
      for (; ; ) {
        const m = /\bmod\s*\(/.exec(text.slice(i));
        if (!m) {
          out += text.slice(i);
          break;
        }
        const start = i + m.index;
        out += text.slice(i, start);
        const open = start + m[0].length - 1;
        let depth = 0;
        let end = -1;
        for (let j = open; j < text.length; j++) {
          if (text[j] === "(") depth++;
          else if (text[j] === ")") {
            depth--;
            if (depth === 0) {
              end = j;
              break;
            }
          }
        }
        if (end === -1) throw new Error("unbalanced mod( in GLSL source");
        const args = splitTopLevel(text.slice(open + 1, end));
        if (args.length !== 2) throw new Error(`mod() with ${args.length} arguments is not supported`);
        const a = args[0];
        const b = args[1];
        out += `((${a}) - (${b}) * floor((${a}) / (${b})))`;
        i = end + 1;
      }
      text = out;
    }
    text = translateAtan(text);
    text = text.replace(
      new RegExp(`\\bconst\\s+(float|int|vec[234]|mat[234])\\s+(${IDENT})\\s*=`, "g"),
      (_, type, name) => `const ${name}: ${glslTypeToWgsl(type)} =`
    );
    text = text.replace(/\bvec([234])\s*\(/g, (_, n) => `vec${n}f(`);
    text = text.replace(/\bmat([234])\s*\(/g, (_, n) => `mat${n}x${n}f(`);
    text = text.replace(/\bfloat\s*\(/g, "f32(");
    text = text.replace(/\bint\s*\(/g, "i32(");
    text = text.replace(/\bfragColor\s*=/g, "return ");
    text = text.replace(
      new RegExp(`\\b(float|int|vec[234]|mat[234])\\s+(${IDENT})\\s*=`, "g"),
      (_, type, name) => `var ${name}: ${glslTypeToWgsl(type)} =`
    );
    text = text.replace(
      new RegExp(`\\b(float|int|vec[234])\\s+(${IDENT})\\s*;`, "g"),
      (_, type, name) => `var ${name}: ${glslTypeToWgsl(type)};`
    );
    text = text.replace(new RegExp(`(${IDENT})\\s*\\+\\+`, "g"), "$1 = $1 + 1");
    text = text.replace(new RegExp(`(${IDENT})\\s*--`, "g"), "$1 = $1 - 1");
    text = splatScalarOverloads(text);
    if (/%/.test(text)) throw new Error("GLSL '%' has no WGSL float equivalent and is not in the port's corpus");
    const globalUniformNames = ["time", "resolution", ...uniformNames];
    for (const name of globalUniformNames) {
      text = text.replace(new RegExp(`\\b${name}\\b`, "g"), `params.${name}`);
    }
    text = text.replace(
      new RegExp(`\\b(void|float|int|vec[234]|mat[234])\\s+(${IDENT})\\s*\\(([^)]*)\\)\\s*\\{`, "g"),
      (_, returnType, name, params) => {
        const wgslParams = params.trim() === "" ? "" : splitTopLevel(params).map((param) => {
          const m = param.match(new RegExp(`^(float|int|vec[234]|mat[234])\\s+(${IDENT})$`));
          if (!m) throw new Error(`Unsupported GLSL parameter '${param.trim()}'`);
          return `${m[2]}: ${glslTypeToWgsl(m[1])}`;
        }).join(", ");
        const ret = returnType === "void" ? "" : ` -> ${glslTypeToWgsl(returnType)}`;
        return `fn ${name}(${wgslParams})${ret} {`;
      }
    );
    return text;
  }
  var HELPERS = "";
  var VERTEX_STAGE = `
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  let positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0)
  );
  let pos = positions[vertexIndex];
  var out: VertexOutput;
  out.position = vec4f(pos, 0.0, 1.0);
  out.uv = pos * 0.5 + vec2f(0.5, 0.5);
  return out;
}
`;
  function buildProgramInterface({ inputs: rawInputs, uniforms }) {
    const inputs = rawInputs.map((i) => typeof i === "string" ? { name: i } : i);
    const lines = [];
    const samplers = {};
    let binding = 0;
    for (const input of inputs) {
      lines.push(`@group(0) @binding(${binding++}) var ${input.name}: texture_2d<f32>;`);
      const samplerName = `${input.name}_sampler`;
      lines.push(`@group(0) @binding(${binding++}) var ${samplerName}: sampler;`);
      samplers[input.name] = samplerName;
    }
    let struct = "";
    if (uniforms.length > 0) {
      const members = uniforms.map((u) => `  ${u.name}: ${u.wgsl},`).join("\n");
      struct = `struct Params {
${members}
}
@group(0) @binding(${binding++}) var<uniform> params: Params;`;
    }
    return { bindings: lines.join("\n"), struct, uniformBindingIndex: uniforms.length > 0 ? binding - 1 : null, samplers };
  }
  function dedupeRepeatedFunctions(text) {
    const lines = text.split("\n");
    const out = [];
    const seen = /* @__PURE__ */ new Map();
    for (let i = 0; i < lines.length; ) {
      const line = lines[i];
      const match = /^\s*fn\s+([A-Za-z_]\w*)/.exec(line);
      if (!match) {
        out.push(line);
        i++;
        continue;
      }
      let depth = 0;
      let started = false;
      let j = i;
      for (; j < lines.length; j++) {
        for (const ch of lines[j]) {
          if (ch === "{") {
            depth++;
            started = true;
          } else if (ch === "}") depth--;
        }
        if (started && depth <= 0) break;
      }
      if (!started || depth !== 0) {
        out.push(line);
        i++;
        continue;
      }
      const block = lines.slice(i, j + 1).join("\n");
      const normalized = lines.slice(i, j + 1).map((l) => l.replace(/^\s+/, "")).join("\n");
      const name = match[1];
      if (seen.has(name)) {
        if (seen.get(name) === normalized) {
          i = j + 1;
          continue;
        }
      } else {
        seen.set(name, normalized);
      }
      out.push(block);
      i = j + 1;
    }
    return out.join("\n");
  }
  function translateFusedProgram(fusedGlsl, { textureInputs, uniformNames, uniformTypes = {} }) {
    for (const name of uniformNames || []) {
      if (/^(?:_|pad)/i.test(name)) {
        throw new Error(`fused WGSL translation: dynamic uniform '${name}' would be unpacked as struct padding by the engine's parseWgslStructByteLayout`);
      }
    }
    const uniforms = [];
    for (const name of uniformNames || []) {
      uniforms.push({ name, wgsl: glslTypeToWgsl(uniformTypes[name] || "float") });
    }
    uniforms.push({ name: "resolution", wgsl: "vec2f" });
    uniforms.push({ name: "time", wgsl: "f32" });
    const inputs = [...textureInputs];
    if (!inputs.some((i) => (typeof i === "string" ? i : i.name) === "prevBuffer")) inputs.push("prevBuffer");
    const { bindings, struct, samplers } = buildProgramInterface({ inputs, uniforms });
    let text = translateGlslStatements(fusedGlsl, { samplers, uniformNames });
    text = text.replace(/\bfn main\(\)/, "@fragment\nfn fs_main(in: VertexOutput) -> @location(0) vec4f");
    text = text.replace(/\bfn main\(/, "@fragment\nfn fs_main(in: VertexOutput) -> @location(0) vec4f");
    text = text.replace(/gl_FragCoord\.x/g, "in.position.x");
    text = text.replace(/gl_FragCoord\.y/g, "in.position.y");
    text = fixMutatedFnParams(text);
    text = dedupeRepeatedFunctions(text);
    for (const name of uniformNames || []) {
      if (new RegExp(`(?<!params\\.)\\b${name}\\b`).test(text)) {
        throw new Error(`fused WGSL translation left a bare dynamic uniform reference: ${name}`);
      }
    }
    return dedupeRepeatedFunctions(`${bindings}

${struct}

${HELPERS}

${UTILITY_WGSL}

${VERTEX_STAGE}

${text}`);
  }
  function buildEffectWgsl({ name, type, glsl: body, wrapperInputs, passInputs }) {
    const uniforms = [
      ...wrapperInputs.map((i) => ({ name: i.name, wgsl: glslTypeToWgsl(i.type) })),
      { name: "resolution", wgsl: "vec2f" },
      { name: "time", wgsl: "f32" }
    ];
    const { bindings, struct, samplers } = buildProgramInterface({ inputs: passInputs, uniforms });
    const translated = translateGlslStatements(body, { samplers });
    const ret = type === "coord" || type === "combineCoord" ? "vec2f" : "vec4f";
    const leading = {
      src: [["_st", "vec2f"]],
      coord: [["_st", "vec2f"]],
      color: [["_c0", "vec4f"]],
      combine: [["_c0", "vec4f"], ["_c1", "vec4f"]],
      combineCoord: [["_st", "vec2f"], ["_c0", "vec4f"]]
    }[type];
    const candidateParams = [
      ...leading,
      ...wrapperInputs.map((i) => [i.name, glslTypeToWgsl(i.type)])
    ];
    const mutated = candidateParams.filter(([arg]) => paramIsMutated(translated, arg));
    const paramToken = ([arg, t]) => mutated.some(([m]) => m === arg) ? `${arg}_in: ${t}` : `${arg}: ${t}`;
    const fnName = `_hydra_${name}`;
    const params = leading.map(paramToken);
    const extraParams = wrapperInputs.map((i) => paramToken([i.name, glslTypeToWgsl(i.type)]));
    const copies = mutated.map(([arg, t]) => `var ${arg}: ${t} = ${arg}_in;`);
    const wrapper = `fn ${fnName}(${[...params, ...extraParams].join(", ")}) -> ${ret} {
${copies.length > 0 ? copies.join("\n") + "\n" : ""}${translated}
}`;
    const sample = (tex, coord) => `textureSample(${tex}, ${samplers[tex]}, ${coord})`;
    let main;
    const st = "let _st = vec2f(in.position.x, params.resolution.y - in.position.y) / params.resolution;";
    if (type === "src") {
      main = `${st}
  return ${fnName}(_st${wrapperInputs.map((i) => `, params.${i.name}`).join("")});`;
    } else if (type === "coord") {
      main = `${st}
  let newUV = ${fnName}(_st${wrapperInputs.map((i) => `, params.${i.name}`).join("")});
  return ${sample("inputTex", "vec2f(newUV.x, 1.0 - newUV.y)")};`;
    } else if (type === "color") {
      main = `${st}
  let _c0 = ${sample("inputTex", "vec2f(_st.x, 1.0 - _st.y)")};
  return ${fnName}(_c0${wrapperInputs.map((i) => `, params.${i.name}`).join("")});`;
    } else if (type === "combine") {
      main = `${st}
  let _c0 = ${sample("inputTex", "vec2f(_st.x, 1.0 - _st.y)")};
  let _c1 = ${sample("tex", "vec2f(_st.x, 1.0 - _st.y)")};
  return ${fnName}(_c0, _c1${wrapperInputs.map((i) => `, params.${i.name}`).join("")});`;
    } else if (type === "combineCoord") {
      main = `${st}
  let _c0 = ${sample("tex", "vec2f(_st.x, 1.0 - _st.y)")};
  let newUV = ${fnName}(_st, _c0${wrapperInputs.map((i) => `, params.${i.name}`).join("")});
  return ${sample("inputTex", "vec2f(newUV.x, 1.0 - newUV.y)")};`;
    } else {
      throw new Error(`Unknown Hydra effect type '${type}'`);
    }
    const mainFn = `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4f {
  ${main}
}`;
    return dedupeRepeatedFunctions(`${bindings}

${struct}

${HELPERS}

${UTILITY_WGSL}

${VERTEX_STAGE}

${wrapper}
${mainFn}`);
  }

  // src/engine/portHydraEffects.js
  var HYDRA_NAMESPACE = "hydra";
  var CALLABLE_ALIASES = { osc: "hydraOsc" };
  var TYPE_LEADING = {
    src: [{ type: "vec2", name: "_st" }],
    coord: [{ type: "vec2", name: "_st" }],
    color: [{ type: "vec4", name: "_c0" }],
    combine: [{ type: "vec4", name: "_c0" }, { type: "vec4", name: "_c1" }],
    combineCoord: [{ type: "vec2", name: "_st" }, { type: "vec4", name: "_c0" }]
  };
  function processInputs(effect) {
    const leading = TYPE_LEADING[effect.type] || [];
    const all = leading.concat(effect.inputs || []);
    return all.slice(1);
  }
  function isSurfaceInput(input) {
    return input.type === "sampler2D" || input.name === "_c0" || input.name === "_c1";
  }
  function classifyInputs(inputs) {
    const wrapperInputs = [];
    const samplerInputs = [];
    for (const def of inputs) {
      if (isSurfaceInput(def)) {
        const samplerName = samplerInputs.length === 0 ? "tex" : "tex2";
        samplerInputs.push({ inputName: def.name, samplerName, def });
      } else {
        wrapperInputs.push(def);
      }
    }
    return { wrapperInputs, samplerInputs };
  }
  var TEMPLATES = {
    src: {
      needsInputTex: false,
      body: (sig, args, _s1, _s2) => `
void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  fragColor = ${sig}(_st${args});
}`
    },
    coord: {
      needsInputTex: true,
      body: (sig, args) => `
void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  vec2 newUV = ${sig}(_st${args});
  fragColor = texture(inputTex, vec2(newUV.x, 1.0 - newUV.y));
}`
    },
    color: {
      needsInputTex: true,
      body: (sig, args) => `
void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  vec4 _c0 = texture(inputTex, vec2(_st.x, 1.0 - _st.y));
  fragColor = ${sig}(_c0${args});
}`
    },
    combine: {
      needsInputTex: true,
      body: (sig, args, sampler1) => `
void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  vec4 _c0 = texture(inputTex, vec2(_st.x, 1.0 - _st.y));
  vec4 _c1 = texture(${sampler1}, vec2(_st.x, 1.0 - _st.y));
  fragColor = ${sig}(_c0, _c1${args});
}`
    },
    combineCoord: {
      needsInputTex: true,
      body: (sig, args, sampler1) => `
void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  vec4 _c0 = texture(${sampler1}, vec2(_st.x, 1.0 - _st.y));
  vec2 newUV = ${sig}(_st, _c0${args});
  fragColor = texture(inputTex, vec2(newUV.x, 1.0 - newUV.y));
}`
    }
  };
  function inputToGlobalSpec(input) {
    if (isSurfaceInput(input)) {
      return {
        type: "surface",
        default: "none",
        unset: "black",
        ui: { label: input.name, category: "input" }
      };
    }
    return {
      type: input.type,
      default: input.default,
      uniform: input.name,
      ui: { label: input.name, control: input.type === "float" ? "slider" : false }
    };
  }
  function inlineUtilities(body) {
    const used = [];
    for (const [name, util] of Object.entries(utility_functions_default)) {
      const re = new RegExp(`\\b${name}\\b\\s*\\(`);
      if (re.test(body)) used.push(util.glsl);
    }
    return used.join("\n");
  }
  function wrapperName(funcName) {
    return `_hydra_${funcName}`;
  }
  function buildSignature(funcName, type, wrapperInputs) {
    const leading = {
      src: [{ type: "vec2", name: "_st" }],
      coord: [{ type: "vec2", name: "_st" }],
      color: [{ type: "vec4", name: "_c0" }],
      combine: [{ type: "vec4", name: "_c0" }, { type: "vec4", name: "_c1" }],
      combineCoord: [{ type: "vec2", name: "_st" }, { type: "vec4", name: "_c0" }]
    }[type];
    const ret = type === "coord" || type === "combineCoord" ? "vec2" : "vec4";
    const allArgs = leading.concat(wrapperInputs);
    const fnName = wrapperName(funcName);
    const signature = `${ret} ${fnName}(${allArgs.map((i) => `${i.type} ${i.name}`).join(", ")})`;
    const callArgs = wrapperInputs.length > 0 ? ", " + wrapperInputs.map((i) => i.name).join(", ") : "";
    return { signature, callArgs, ret, fnName };
  }
  function buildShader(effect) {
    const { name, type } = effect;
    const tmpl = TEMPLATES[type];
    if (!tmpl) throw new Error(`Hydra effect '${name}' has unknown type '${type}'`);
    const body = hydraGlslBody(effect);
    const inputs = processInputs(effect);
    const { wrapperInputs, samplerInputs } = classifyInputs(inputs);
    const { signature, callArgs, fnName } = buildSignature(name, type, wrapperInputs);
    const utilities = inlineUtilities(body);
    const uniformLines = wrapperInputs.map((i) => `uniform ${i.type} ${i.name};`).join("\n");
    const samplerLines = [];
    if (tmpl.needsInputTex) samplerLines.push("uniform sampler2D inputTex;");
    for (const s of samplerInputs) samplerLines.push(`uniform sampler2D ${s.samplerName};`);
    const sampler1 = samplerInputs[0]?.samplerName || null;
    const sampler2 = samplerInputs[1]?.samplerName || null;
    const wrapper = `${signature} {
  ${body}
}`;
    return `#version 300 es
precision highp float;
precision highp int;

uniform vec2 resolution;
uniform float time;
// prevBuffer = previous-frame contents of the current output.
// Declared unconditionally so the built-in prev effect (and any user effect
// added via setFunction) can sample it without redeclaring.
uniform sampler2D prevBuffer;
${samplerLines.join("\n")}
${uniformLines}

out vec4 fragColor;

${utilities}

${wrapper}
${tmpl.body(fnName, callArgs, sampler1, sampler2)}
`;
  }
  function buildEffectDefinition(effect, Effect) {
    const { name, type } = effect;
    const tmpl = TEMPLATES[type];
    if (!tmpl) throw new Error(`Hydra effect '${name}' has unknown type '${type}'`);
    const inputs = processInputs(effect);
    const { wrapperInputs, samplerInputs } = classifyInputs(inputs);
    const globals = {};
    for (const input of wrapperInputs) {
      globals[input.name] = inputToGlobalSpec(input);
    }
    for (const s of samplerInputs) {
      globals[s.samplerName] = {
        type: "surface",
        default: "none",
        unset: "black",
        ui: { label: s.samplerName, category: "input" }
      };
    }
    const passInputs = {};
    if (tmpl.needsInputTex) passInputs.inputTex = "inputTex";
    for (const s of samplerInputs) passInputs[s.samplerName] = s.samplerName;
    passInputs.prevBuffer = "feedback";
    const passUniforms = {};
    for (const input of wrapperInputs) {
      passUniforms[input.name] = input.name;
    }
    return new Effect({
      name: name.charAt(0).toUpperCase() + name.slice(1),
      namespace: HYDRA_NAMESPACE,
      func: name,
      starter: type === "src",
      tags: [type],
      description: `Hydra ${type} effect: ${name}`,
      globals,
      textures: {
        out: { format: "rgba32f" }
      },
      passes: [
        {
          name: "render",
          program: name,
          type: "render",
          inputs: passInputs,
          uniforms: passUniforms,
          outputs: { fragColor: "outputTex" }
        }
      ]
    });
  }
  function hydraPassTextureInputs(effect) {
    const tmpl = TEMPLATES[effect.type];
    if (!tmpl) throw new Error(`Hydra effect '${effect.name}' has unknown type '${effect.type}'`);
    const { samplerInputs } = classifyInputs(processInputs(effect));
    const names = [];
    if (tmpl.needsInputTex) names.push("inputTex");
    for (const s of samplerInputs) names.push(s.samplerName);
    names.push("prevBuffer");
    return names;
  }
  function registerHydraEffect(effect, engine) {
    const eng = engine || getEngine();
    const definition = buildEffectDefinition(effect, eng.Effect);
    const shader = buildShader(effect);
    const tmpl = TEMPLATES[effect.type];
    const { wrapperInputs, samplerInputs } = classifyInputs(processInputs(effect));
    if (!definition.shaders) definition.shaders = {};
    definition.shaders[effect.name] = {
      glsl: shader,
      // WebGPU backend source: translated from the same GLSL. The
      // shared per-effect program is a fallback path — fused chain programs
      // carry their own exact-typed WGSL — so its uniform members are f32.
      wgsl: buildEffectWgsl({
        name: effect.name,
        type: effect.type,
        glsl: hydraGlslBody(effect),
        wrapperInputs,
        passInputs: [
          ...tmpl.needsInputTex ? ["inputTex"] : [],
          ...samplerInputs.map((s) => s.samplerName),
          "prevBuffer"
        ]
      })
    };
    eng.registerEffect(effect.name, definition);
    eng.registerEffect(`${HYDRA_NAMESPACE}.${effect.name}`, definition);
    eng.registerEffect(`${HYDRA_NAMESPACE}/${effect.name}`, definition);
    const callableName = CALLABLE_ALIASES[effect.name] || effect.name;
    if (callableName !== effect.name) {
      eng.registerEffect(`${HYDRA_NAMESPACE}.${callableName}`, definition);
    }
    const args = Object.entries(definition.globals || {}).map(([key, spec]) => {
      const arg = {
        name: key,
        type: spec.type === "vec4" ? "color" : spec.type,
        default: spec.default,
        enum: spec.enum || spec.enumPath,
        enumPath: spec.enum || spec.enumPath,
        min: spec.min,
        max: spec.max,
        uniform: spec.uniform,
        choices: spec.choices
      };
      if (spec.inheritsSeed !== void 0) arg.inheritsSeed = spec.inheritsSeed;
      if (spec.unset !== void 0) arg.unset = spec.unset;
      if (spec.displayOrder !== void 0) arg.displayOrder = spec.displayOrder;
      if (spec.ui !== void 0) arg.ui = spec.ui;
      return arg;
    });
    const opSpec = { name: callableName, args };
    eng.registerOp(`${HYDRA_NAMESPACE}.${callableName}`, opSpec);
    if (eng.isStarterEffect({
      namespace: HYDRA_NAMESPACE,
      name: effect.name,
      instance: definition
    })) {
      eng.registerStarterOps([
        callableName,
        `${HYDRA_NAMESPACE}.${callableName}`
      ]);
    }
    return definition;
  }
  function registerAllHydraEffects(engine) {
    const eng = engine || getEngine();
    const builtins = glsl_functions_default().filter(isExecutableHydraEffect);
    for (const effect of builtins) {
      registerHydraEffect(effect, eng);
    }
  }

  // src/engine/fuseHydraPlan.js
  var EFFECTS = new Map(
    glsl_functions_default().filter(isExecutableHydraEffect).map((effect) => [effect.name, effect])
  );
  var INSTALLED = Symbol("hydraCompilerInstalled");
  var PROMOTED_SURFACES = /* @__PURE__ */ new WeakMap();
  var CREATE_SURFACES_WRAPPERS = /* @__PURE__ */ new WeakMap();
  var COMPILE_QUEUES = /* @__PURE__ */ new WeakMap();
  var surfaceBackupIndex = 0;
  var HYDRA_SURFACE_SPEC = Object.freeze({
    width: "screen",
    height: "screen",
    format: "rgba8",
    usage: ["render", "sample", "copySrc", "copyDst"]
  });
  var LEADING_ARGUMENTS = {
    src: [{ type: "vec2", name: "_st" }],
    coord: [{ type: "vec2", name: "_st" }],
    color: [{ type: "vec4", name: "_c0" }],
    combine: [
      { type: "vec4", name: "_c0" },
      { type: "vec4", name: "_c1" }
    ],
    combineCoord: [
      { type: "vec2", name: "_st" },
      { type: "vec4", name: "_c0" }
    ]
  };
  function effectName(step) {
    if (!step.op.startsWith("hydra.")) return null;
    const name = step.op.slice("hydra.".length);
    return name === "hydraOsc" ? "osc" : name;
  }
  function isTextureInput(_effect, input) {
    return input.type === "sampler2D";
  }
  function textureArgumentName(effect) {
    const sampler = (effect.inputs || []).find((input) => isTextureInput(effect, input));
    if (sampler) return sampler.name;
    if (effect.type === "combine" || effect.type === "combineCoord") return "tex";
    return null;
  }
  var DISCRETE_INT_LIMIT = 16777216;
  function isRuntimeIntegerFunction(value, spec) {
    return spec?.type === "int" && typeof value?.fn === "function";
  }
  function coerceHydraIntLiteral(value, input = {}, validateClampedResult = false) {
    const unsigned = input.type === "uint";
    const name = input.name || "int";
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new TypeError(`Hydra integer input '${name}' must be a finite number`);
    }
    let rounded = Math.round(value);
    if (!validateClampedResult && (Math.abs(value) >= DISCRETE_INT_LIMIT || Math.abs(rounded) >= DISCRETE_INT_LIMIT)) {
      throw new RangeError(`Hydra integer input '${name}' must satisfy |value| < 2^24`);
    }
    if (input.min !== void 0 && rounded < input.min) rounded = input.min;
    if (input.max !== void 0 && rounded > input.max) rounded = input.max;
    if (Math.abs(rounded) >= DISCRETE_INT_LIMIT) {
      throw new RangeError(`Hydra integer input '${name}' rounds outside |value| < 2^24`);
    }
    if (rounded === 0) rounded = 0;
    if (unsigned) {
      if (rounded < 0) {
        throw new RangeError(`Hydra unsigned integer input '${name}' must be non-negative`);
      }
      return `${rounded >>> 0}u`;
    }
    return String(rounded);
  }
  function hasLegacyShadersPragma(source, engine) {
    if (typeof engine?.extractShadersPragma === "function") {
      return Boolean(engine.extractShadersPragma(source));
    }
    if (typeof source !== "string") return false;
    const lines = source.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/);
    let sawSearch = false;
    for (const rawLine of lines) {
      const line = rawLine.replace(/\/\/.*$/, "").trim();
      if (!line) continue;
      if (!sawSearch) {
        if (/^search\b/.test(line)) {
          sawSearch = true;
          continue;
        }
        return false;
      }
      if (/^(?:seed|gamut|camera|migration)\b/.test(line)) continue;
      if (/^shaders\s+1(?:\.(?:0|[1-9][0-9]*)){0,2};*$/.test(line)) return true;
      return false;
    }
    return false;
  }
  function valueLiteral(value, input, temp, bindings, bindingTypes) {
    const type = input.type;
    if (value && typeof value === "object" && (["Oscillator", "Midi", "Audio"].includes(value.type || value._ast?.type) || isRuntimeIntegerFunction(value, input))) {
      const uniform = `hydra_${temp}_${input.name}`;
      bindings[uniform] = {
        value,
        min: input.min ?? 0,
        max: input.max ?? 100,
        ...type === "int" ? { type: "int" } : {}
      };
      bindingTypes[uniform] = type;
      return uniform;
    }
    const resolved = value && typeof value === "object" && "value" in value ? value.value : value;
    if (type === "int" || type === "uint") {
      if (typeof resolved === "boolean") return type === "uint" ? resolved ? "1u" : "0u" : resolved ? "1" : "0";
      return coerceHydraIntLiteral(resolved, input);
    }
    if (typeof resolved === "number" && Number.isFinite(resolved)) {
      const str = Object.is(resolved, -0) ? "-0.0" : String(resolved);
      const floatLiteral = !str.includes(".") && !str.includes("e") && !str.includes("E") ? `${str}.0` : str;
      if (/^vec[234]$/.test(type)) {
        return `${type}(${floatLiteral})`;
      }
      if (type === "float" || !type) {
        return floatLiteral;
      }
      return Number.isInteger(resolved) ? str : floatLiteral;
    }
    if (typeof resolved === "boolean") {
      if (/^vec[234]$/.test(type)) {
        return `${type}(${resolved ? "1.0" : "0.0"})`;
      }
      if (type === "float") return resolved ? "1.0" : "0.0";
      return resolved ? "true" : "false";
    }
    if (Array.isArray(resolved)) {
      if (!/^vec[234]$/.test(type)) throw new Error(`Unsupported Hydra input type '${type}'`);
      return `${type}(${resolved.map((item, index) => valueLiteral(
        item,
        { type: "float", name: `${input.name}_${index}`, min: input.min, max: input.max },
        temp,
        bindings,
        bindingTypes
      )).join(", ")})`;
    }
    throw new Error(`Unsupported dynamic Hydra input '${String(resolved)}'`);
  }
  function wrapperName2(name) {
    return `_hydra_${name}`;
  }
  function buildWrapper(effect) {
    const leading = LEADING_ARGUMENTS[effect.type];
    const inputs = (effect.inputs || []).filter((input, index) => !isTextureInput(effect, input, index));
    const returnType = effect.type === "coord" || effect.type === "combineCoord" ? "vec2" : "vec4";
    const args = leading.concat(inputs).map((input) => `${input.type} ${input.name}`).join(", ");
    return `${returnType} ${wrapperName2(effect.name)}(${args}) {
${hydraGlslBody(effect)}
}`;
  }
  function buildNode(step, effect, steps, bindings, bindingTypes) {
    const inputs = effect.inputs || [];
    const values = inputs.filter((input, index) => !isTextureInput(effect, input, index)).map((input) => valueLiteral(
      step.args?.[input.name] ?? input.default,
      input,
      step.temp,
      bindings,
      bindingTypes
    ));
    const suffix = values.length > 0 ? `, ${values.join(", ")}` : "";
    const upstream = step.from == null ? null : `_hydra_node_${step.from}`;
    const textureInput = textureArgumentName(effect);
    let nested = null;
    if (textureInput) {
      const reference = step.args?.[textureInput];
      if (reference?.kind !== "temp" || !steps.has(reference.index)) {
        throw new Error(`Hydra effect '${effect.name}' requires a Hydra texture input`);
      }
      nested = `_hydra_node_${reference.index}`;
    }
    let expression;
    if (effect.type === "src") {
      if (textureInput) throw new Error(`Hydra source '${effect.name}' cannot be fused`);
      expression = `${wrapperName2(effect.name)}(_st${suffix})`;
    } else if (!upstream) {
      throw new Error(`Hydra effect '${effect.name}' has no upstream source`);
    } else if (effect.type === "coord") {
      expression = `${upstream}(${wrapperName2(effect.name)}(_st${suffix}))`;
    } else if (effect.type === "color") {
      expression = `${wrapperName2(effect.name)}(${upstream}(_st)${suffix})`;
    } else if (effect.type === "combine") {
      expression = `${wrapperName2(effect.name)}(${upstream}(_st), ${nested}(_st)${suffix})`;
    } else if (effect.type === "combineCoord") {
      expression = `${upstream}(${wrapperName2(effect.name)}(_st, ${nested}(_st)${suffix}))`;
    } else {
      throw new Error(`Unsupported Hydra effect type '${effect.type}'`);
    }
    return `vec4 _hydra_node_${step.temp}(vec2 _st) {
  return ${expression};
}`;
  }
  function usedUtilities(effects) {
    const bodies = effects.map((effect) => effect.glsl).join("\n");
    return Object.entries(utility_functions_default).filter(([name]) => new RegExp(`\\b${name}\\b\\s*\\(`).test(bodies)).map(([, utility]) => utility.glsl);
  }
  function reachableHydraSteps(finalTemp, steps) {
    const reachable = /* @__PURE__ */ new Map();
    function visit(temp) {
      if (reachable.has(temp)) return;
      const step = steps.get(temp);
      const name = step && effectName(step);
      const effect = name && EFFECTS.get(name);
      if (!step || !effect) throw new Error("Plan contains a non-Hydra node");
      reachable.set(temp, { step, effect });
      if (step.from != null && effect.type !== "src") visit(step.from);
      const textureInput = textureArgumentName(effect);
      if (textureInput) {
        const reference = step.args?.[textureInput];
        if (reference?.kind !== "temp") {
          throw new Error(`Hydra effect '${name}' uses an external texture`);
        }
        visit(reference.index);
      }
    }
    visit(finalTemp);
    return [...reachable.values()].sort((a, b) => a.step.temp - b.step.temp);
  }
  function buildShader2(nodes, finalTemp) {
    const effects = [...new Map(nodes.map(({ effect }) => [effect.name, effect])).values()];
    const utilities = usedUtilities(effects);
    const wrappers = effects.map(buildWrapper);
    const steps = new Map(nodes.map(({ step }) => [step.temp, step]));
    const uniformBindings = {};
    const bindingTypes = {};
    const nodeFunctions = nodes.map(({ step, effect }) => buildNode(
      step,
      effect,
      steps,
      uniformBindings,
      bindingTypes
    ));
    const bindingDeclarations = Object.entries(bindingTypes).map(([name, type]) => `uniform ${type} ${name};`).join("\n");
    const glsl = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 resolution;
uniform float time;
uniform sampler2D prevBuffer;
${bindingDeclarations}

out vec4 fragColor;

${utilities.join("\n\n")}

${wrappers.join("\n\n")}

${nodeFunctions.join("\n\n")}

void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  fragColor = _hydra_node_${finalTemp}(_st);
}
`;
    return { glsl, uniformBindings, bindingTypes };
  }
  function reconcileElementOutputFormats(pipeline) {
    const textures = pipeline?.graph?.textures;
    const passes = pipeline?.graph?.passes;
    const backend = pipeline?.backend;
    if (!(textures instanceof Map) || !Array.isArray(passes) || !backend?.textures) return;
    for (const pass of passes) {
      if (!pass?.stateId || !pass.nodeId) continue;
      const elementSpec = textures.get(`${pass.stateId}_out`);
      const format = elementSpec?.format;
      if (!format) continue;
      for (const texId of Object.values(pass.outputs || {})) {
        if (texId !== `${pass.nodeId}_out`) continue;
        const existing = backend.textures.get(texId);
        textures.set(texId, { ...elementSpec });
        if (!existing || existing.format === format) continue;
        pipeline.recreateTexturePreserving(texId, {
          ...elementSpec,
          width: existing.width,
          height: existing.height
        });
      }
    }
  }
  function buildHydraShaderOverrides(compiled, promotedSurfaces = null) {
    const shaderOverrides = {};
    const outputSurfaces = [];
    const preserveSurfaces = [];
    const retainSurfaces = [];
    const uniformBindings = {};
    const effectivePromoted = new Set(
      promotedSurfaces instanceof Map ? promotedSurfaces.keys() : promotedSurfaces || []
    );
    for (const plan of compiled?.plans || []) {
      const chain = plan.chain || [];
      const writeStep = [...chain].reverse().find((step) => step.op === "_write");
      const finalTemp = writeStep?.from;
      const output = plan.write?.name || writeStep?.args?.tex?.name;
      for (const step of chain) {
        if (step.op === "_write") continue;
        for (const value of Object.values(step.args || {})) {
          if (value?.kind === "output") retainSurfaces.push(value.name);
        }
        if (output && effectName(step) === "prev") {
          preserveSurfaces.push(output);
          retainSurfaces.push(output);
        }
      }
      if (finalTemp == null || !output) continue;
      const steps = new Map(
        chain.filter((step) => !step.builtin).map((step) => [step.temp, step])
      );
      const finalStep = steps.get(finalTemp);
      if (finalStep && effectName(finalStep)) {
        outputSurfaces.push(output);
        effectivePromoted.add(output);
        for (const step of steps.values()) {
          const name = effectName(step);
          if (!name) continue;
          for (const value of Object.values(step.args || {})) {
            if (value?.kind === "output") {
              if (value.name === output) preserveSurfaces.push(output);
            }
          }
        }
      } else if (output) {
        const readsPromotedSurface = (plan.chain || []).some((step) => step.op !== "_write" && Object.values(step.args || {}).some((value) => value?.kind === "output" && effectivePromoted.has(value.name)));
        if (readsPromotedSurface) {
          if (!outputSurfaces.includes(output)) {
            outputSurfaces.push(output);
            preserveSurfaces.push(output);
          }
          effectivePromoted.add(output);
        } else {
          effectivePromoted.delete(output);
        }
      }
      try {
        const nodes = reachableHydraSteps(finalTemp, steps);
        const final = nodes.find(({ step }) => step.temp === finalTemp);
        const fused = buildShader2(nodes, finalTemp);
        const override = { glsl: fused.glsl };
        try {
          override.wgsl = translateFusedProgram(fused.glsl, {
            textureInputs: hydraPassTextureInputs(final.effect),
            uniformNames: Object.keys(fused.uniformBindings),
            uniformTypes: fused.bindingTypes
          });
        } catch (_) {
        }
        shaderOverrides[finalTemp] = {
          [final.effect.name]: override
        };
        if (Object.keys(fused.uniformBindings).length > 0) {
          uniformBindings[finalTemp] = fused.uniformBindings;
        }
      } catch (_) {
      }
    }
    const result = {
      shaderOverrides,
      outputSurfaces: [...new Set(outputSurfaces)]
    };
    if (preserveSurfaces.length > 0) {
      result.preserveSurfaces = [...new Set(preserveSurfaces)];
    }
    if (retainSurfaces.length > 0) {
      result.retainSurfaces = [...new Set(retainSurfaces)];
    }
    if (Object.keys(uniformBindings).length > 0) result.uniformBindings = uniformBindings;
    return result;
  }
  function mergeShaderOverrides(generated, supplied = {}) {
    const merged = {};
    for (const [temp, programs] of Object.entries(generated)) {
      merged[temp] = { ...programs };
    }
    for (const [temp, programs] of Object.entries(supplied)) {
      merged[temp] = { ...merged[temp] || {}, ...programs };
    }
    return merged;
  }
  function destroyBackups(backend, backups) {
    for (const backup of backups) {
      try {
        backend?.destroyTexture?.(backup.name);
      } catch (_) {
      }
    }
  }
  function backupSurfaceRead(pipeline, surface) {
    const { backend } = pipeline;
    const state = pipeline.surfaces.get(surface);
    const texture = state && backend.textures.get(state.read);
    if (!state || !texture || typeof backend.createTexture !== "function" || typeof backend.copyTexture !== "function") {
      throw new Error(`Cannot preserve Hydra surface '${surface}' during format migration`);
    }
    const name = `_hydra_surface_backup_${surface}_${surfaceBackupIndex++}`;
    backend.createTexture(name, {
      width: texture.width,
      height: texture.height,
      format: texture.format,
      usage: ["render", "sample", "copySrc", "copyDst"]
    });
    try {
      backend.copyTexture(state.read, name);
    } catch (error) {
      try {
        backend.destroyTexture?.(name);
      } catch (_) {
      }
      throw error;
    }
    return { name, surface };
  }
  function reconcileSurfaceFormats(renderer, outputSurfaces, preserveSurfaces = [], retainSurfaces = [], preBackups = []) {
    const pipeline = renderer.pipeline;
    if (!pipeline?.graph?.textures || !pipeline.backend?.textures || !pipeline.surfaces) {
      destroyBackups(pipeline?.backend, preBackups);
      return;
    }
    const promoted = new Set(outputSurfaces);
    const preserve = new Set(preserveSurfaces);
    const retain = new Set(retainSurfaces);
    const previous = PROMOTED_SURFACES.get(renderer) || /* @__PURE__ */ new Map();
    const current = /* @__PURE__ */ new Map();
    const touched = /* @__PURE__ */ new Set([...previous.keys(), ...promoted]);
    for (const surface of promoted) {
      const existing = pipeline.graph.textures.get(`global_${surface}`);
      const hasPolicy = existing?.mipmaps !== void 0 || existing?.persistent !== void 0;
      const spec = hasPolicy ? {
        ...HYDRA_SURFACE_SPEC,
        ...existing.mipmaps !== void 0 ? { mipmaps: existing.mipmaps } : {},
        ...existing.persistent !== void 0 ? { persistent: existing.persistent } : {}
      } : HYDRA_SURFACE_SPEC;
      pipeline.graph.textures.set(`global_${surface}`, spec);
      current.set(surface, spec);
    }
    for (const surface of retain) {
      if (current.has(surface) || !previous.has(surface)) continue;
      const spec = previous.get(surface);
      pipeline.graph.textures.set(`global_${surface}`, spec);
      current.set(surface, spec);
    }
    for (const [surface, spec] of previous) {
      const key = `global_${surface}`;
      if (!current.has(surface) && pipeline.graph.textures.get(key) === spec) {
        pipeline.graph.textures.delete(key);
      }
    }
    const backups = [...preBackups];
    const surfacesToMigrate = [];
    try {
      for (const surface of touched) {
        const state = pipeline.surfaces.get(surface);
        if (!state) continue;
        const key = `global_${surface}`;
        const desired = pipeline.graph.textures.get(key)?.format || "rgba16f";
        const actual = pipeline.backend.textures.get(state.read)?.format;
        if (actual === desired) continue;
        if (preserve.has(surface) && pipeline.backend.getName?.() === "WebGPU") {
          const base = current.get(surface) || HYDRA_SURFACE_SPEC;
          const retained = { ...base, format: actual };
          pipeline.graph.textures.set(key, retained);
          current.set(surface, retained);
          continue;
        }
        if (preserve.has(surface) && !backups.some((b) => b.surface === surface)) {
          backups.push(backupSurfaceRead(pipeline, surface));
        }
        surfacesToMigrate.push({ surface, state });
      }
    } catch (error) {
      destroyBackups(pipeline.backend, backups);
      throw error;
    }
    let recreate = false;
    for (const { surface, state } of surfacesToMigrate) {
      try {
        pipeline.backend.destroyTexture(state.read);
      } catch (_) {
      }
      try {
        pipeline.backend.destroyTexture(state.write);
      } catch (_) {
      }
      pipeline.surfaces.delete(surface);
      recreate = true;
    }
    if (recreate) {
      try {
        pipeline.createSurfaces();
        for (const backup of backups) {
          const state = pipeline.surfaces.get(backup.surface);
          if (!state) throw new Error(`Hydra surface '${backup.surface}' was not recreated`);
          pipeline.backend.copyTexture(backup.name, state.read);
        }
      } finally {
        destroyBackups(pipeline.backend, backups);
      }
    } else if (backups.length > 0) {
      try {
        for (const backup of backups) {
          const state = pipeline.surfaces.get(backup.surface);
          if (state) {
            pipeline.backend.copyTexture(backup.name, state.read);
          }
        }
      } finally {
        destroyBackups(pipeline.backend, backups);
      }
    }
    PROMOTED_SURFACES.set(renderer, current);
  }
  function applyUniformBindings(pipeline, uniformBindings = {}) {
    for (const [temp, bindings] of Object.entries(uniformBindings)) {
      const passes = (pipeline?.graph?.passes || []).filter((pass) => pass.nodeId === `node_${temp}`);
      for (const pass of passes) {
        pass.uniforms ||= {};
        pass.uniformSpecs ||= {};
        for (const [name, binding] of Object.entries(bindings)) {
          pass.uniforms[name] = binding.value;
          pass.uniformSpecs[name] = {
            min: binding.min,
            max: binding.max,
            ...binding.type ? { type: binding.type } : {}
          };
        }
      }
    }
  }
  function installHydraCompiler(engine) {
    const prototype = engine?.CanvasRenderer?.prototype;
    if (!prototype || typeof prototype.compile !== "function" || typeof engine.compile !== "function") {
      throw new Error("Noisemaker CanvasRenderer compiler is required");
    }
    if (prototype[INSTALLED]) return engine;
    const compile = prototype.compile;
    Object.defineProperty(prototype, INSTALLED, { value: true });
    async function runCompileWithHydraParity(source, options = {}) {
      if (hasLegacyShadersPragma(source, engine)) {
        return compile.call(this, source, options);
      }
      const compiled = engine.compile(source, options);
      const previous = PROMOTED_SURFACES.get(this) || /* @__PURE__ */ new Map();
      const hydra = buildHydraShaderOverrides(compiled, previous);
      const promoted = new Set(hydra.outputSurfaces);
      const retain = new Set(hydra.retainSurfaces);
      const preserve = new Set(hydra.preserveSurfaces);
      const current = /* @__PURE__ */ new Map();
      const existingPipeline = this.pipeline;
      const isWebGPU = existingPipeline?.backend?.getName?.() === "WebGPU";
      for (const surface of promoted) {
        const existingSpec = existingPipeline?.graph?.textures?.get?.(`global_${surface}`);
        const hasPolicy = existingSpec?.mipmaps !== void 0 || existingSpec?.persistent !== void 0;
        const baseSpec = hasPolicy ? {
          ...HYDRA_SURFACE_SPEC,
          ...existingSpec.mipmaps !== void 0 ? { mipmaps: existingSpec.mipmaps } : {},
          ...existingSpec.persistent !== void 0 ? { persistent: existingSpec.persistent } : {}
        } : HYDRA_SURFACE_SPEC;
        if (isWebGPU && preserve.has(surface)) {
          const state = existingPipeline?.surfaces?.get(surface);
          const actual = state && existingPipeline?.backend?.textures?.get(state.read)?.format;
          if (actual && actual !== baseSpec.format) {
            current.set(surface, { ...baseSpec, format: actual });
            continue;
          }
        }
        current.set(surface, baseSpec);
      }
      for (const surface of retain) {
        if (current.has(surface) || !previous.has(surface)) continue;
        current.set(surface, previous.get(surface));
      }
      const backups = [];
      let restoreCreateSurfaces = null;
      if (existingPipeline) {
        if (existingPipeline.surfaces && existingPipeline.backend?.textures) {
          try {
            for (const surface of existingPipeline.surfaces.keys()) {
              const state = existingPipeline.surfaces.get(surface);
              if (!state) continue;
              const actual = existingPipeline.backend.textures.get(state.read)?.format;
              const desired = current.get(surface)?.format || "rgba16f";
              if (actual && actual !== desired && preserve.has(surface)) {
                backups.push(backupSurfaceRead(existingPipeline, surface));
              }
            }
          } catch (error) {
            destroyBackups(existingPipeline.backend, backups);
            throw error;
          }
        }
        if (typeof existingPipeline.createSurfaces === "function") {
          let wrapperState = CREATE_SURFACES_WRAPPERS.get(existingPipeline);
          if (!wrapperState) {
            const origCreateSurfaces = existingPipeline.createSurfaces;
            const hadOwnProperty = Object.prototype.hasOwnProperty.call(existingPipeline, "createSurfaces");
            const activeSpecs = [];
            const createSurfacesWithHydraParity = function() {
              if (this.graph?.textures && activeSpecs.length > 0) {
                const latest = activeSpecs[activeSpecs.length - 1];
                for (const [surface, spec] of latest) {
                  this.graph.textures.set(`global_${surface}`, spec);
                }
              }
              return origCreateSurfaces.call(this);
            };
            wrapperState = {
              origCreateSurfaces,
              hadOwnProperty,
              wrapper: createSurfacesWithHydraParity,
              activeSpecs
            };
            CREATE_SURFACES_WRAPPERS.set(existingPipeline, wrapperState);
            existingPipeline.createSurfaces = createSurfacesWithHydraParity;
          }
          wrapperState.activeSpecs.push(current);
          let restored = false;
          restoreCreateSurfaces = () => {
            if (restored) return;
            restored = true;
            const idx = wrapperState.activeSpecs.lastIndexOf(current);
            if (idx >= 0) wrapperState.activeSpecs.splice(idx, 1);
            if (wrapperState.activeSpecs.length === 0) {
              CREATE_SURFACES_WRAPPERS.delete(existingPipeline);
              if (existingPipeline.createSurfaces === wrapperState.wrapper) {
                if (wrapperState.hadOwnProperty) {
                  existingPipeline.createSurfaces = wrapperState.origCreateSurfaces;
                } else {
                  delete existingPipeline.createSurfaces;
                }
              }
            }
          };
        }
      }
      let pipeline;
      let succeeded = false;
      try {
        pipeline = await compile.call(this, source, {
          ...options,
          shaderOverrides: mergeShaderOverrides(
            hydra.shaderOverrides,
            options.shaderOverrides
          )
        });
        succeeded = true;
      } finally {
        if (restoreCreateSurfaces) restoreCreateSurfaces();
        if (!succeeded) {
          destroyBackups(existingPipeline?.backend, backups);
        }
      }
      if (!pipeline || this.pipeline !== pipeline) {
        destroyBackups(existingPipeline?.backend, backups);
        return pipeline;
      }
      reconcileElementOutputFormats(pipeline);
      if (existingPipeline && existingPipeline !== pipeline) {
        destroyBackups(existingPipeline?.backend, backups);
        backups.length = 0;
      }
      applyUniformBindings(pipeline, hydra.uniformBindings);
      reconcileSurfaceFormats(
        this,
        hydra.outputSurfaces,
        hydra.preserveSurfaces,
        hydra.retainSurfaces,
        backups
      );
      return pipeline;
    }
    prototype.compile = function compileWithHydraParity(source, options = {}) {
      const run = () => runCompileWithHydraParity.call(this, source, options);
      const previousQueue = COMPILE_QUEUES.get(this);
      const pending = previousQueue ? previousQueue.then(run, run) : run();
      const tail = pending.then(() => {
      }, () => {
      });
      COMPILE_QUEUES.set(this, tail);
      tail.then(() => {
        if (COMPILE_QUEUES.get(this) === tail) COMPILE_QUEUES.delete(this);
      });
      return pending;
    };
    return engine;
  }

  // src/index.js
  var NAMESPACE_DESCRIPTION = "Hydra effects ported to the Noisemaker engine";
  function registerHydraEffects(engine) {
    if (!engine || typeof engine.registerNamespace !== "function") {
      throw new Error("Noisemaker engine with registerNamespace() is required");
    }
    engine.registerNamespace(HYDRA_NAMESPACE, {
      description: NAMESPACE_DESCRIPTION
    });
    registerAllHydraEffects(engine);
    installHydraCompiler(engine);
    return engine;
  }
  async function loadHydraEffects({
    engine,
    cdn = DEFAULT_CDN
  } = {}) {
    const resolvedEngine = engine || await loadEngine(cdn);
    return registerHydraEffects(resolvedEngine);
  }
  return __toCommonJS(index_exports);
})();
