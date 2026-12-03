/* ProcessKit engineering core. No DOM access: loaded by index.html and by the Node tests. */
"use strict";
(function(root){
const R = 8.314462; // J/mol.K
const g = 9.80665;
const fmt = (x, d = 2) => !isFinite(x) ? "-" : Math.abs(x) >= 1e5 ? x.toExponential(2) : x.toFixed(d);

/* ---------- shared engineering functions ---------- */
function frictionFactor(Re, eps, D){            // Darcy: laminar 64/Re, else Colebrook-White (iterated)
  if (Re < 2300) return 64 / Re;
  const rr = eps / D;
  let f = 0.25 / Math.pow(Math.log10(rr/3.7 + 5.74/Math.pow(Re,0.9)), 2);  // Swamee-Jain start
  for (let i = 0; i < 50; i++){
    const fn = Math.pow(-2 * Math.log10(rr/3.7 + 2.51/(Re*Math.sqrt(f))), -2);
    if (Math.abs(fn - f) < 1e-12) return fn;
    f = fn;
  }
  return f;
}
const T_CRIT = 373.946;                          // °C, water critical point
function waterVapourPressure(T){                // kPa, IAPWS-IF97 region 4, valid 0.01–373.946 °C
  const n=[0,0.11670521452767e4,-0.72421316703206e6,-0.17073846940092e2,0.12020824702470e5,-0.32325550322333e7,
           0.14915108613530e2,-0.48232657361591e4,0.40511340542057e6,-0.23855557567849,0.65017534844798e3];
  const Tk=T+273.15, th=Tk+n[9]/(Tk-n[10]);
  const A=th*th+n[1]*th+n[2], B=n[3]*th*th+n[4]*th+n[5], C=n[6]*th*th+n[7]*th+n[8];
  return Math.pow(2*C/(-B+Math.sqrt(B*B-4*A*C)),4)*1000;
}

function segmentArea(h, D){                      // m², liquid cross-section at depth h in a horizontal cylinder
  const r=D/2, x=Math.min(Math.max(h,0),D);
  return r*r*Math.acos((r-x)/r) - (r-x)*Math.sqrt(2*r*x - x*x);
}
function dropletVt(d, rhol, rhog, mu){           // m/s, terminal velocity; Cd = 24/Re + 3/√Re + 0.34 (Arnold & Stewart)
  let vt = g*d*d*(rhol-rhog)/(18*mu);            // Stokes start
  for(let i=0;i<200;i++){
    const Re=Math.max(rhog*vt*d/mu,1e-12), Cd=24/Re+3/Math.sqrt(Re)+0.34;
    const vn=Math.sqrt(4*g*d*(rhol-rhog)/(3*rhog*Cd));
    if(Math.abs(vn-vt)<1e-12*vn) return vn;
    vt=0.5*(vt+vn);
  }
  return vt;
}

function airViscosity(T){                         // Pa·s, Sutherland, T in °C
  const Tk=T+273.15; return 1.716e-5*Math.pow(Tk/273.15,1.5)*(273.15+110.4)/(Tk+110.4);
}
function cunningham(d, T, P){                      // slip correction; d m, T °C, P kPa(a); air mean free path from kinetic theory
  const Tk=T+273.15, lam=airViscosity(T)/(P*1000)*Math.sqrt(Math.PI*R*Tk/(2*0.02896));
  return 1 + lam/d*(2.514 + 0.8*Math.exp(-0.55*d/lam));
}
function venturiDropSize(vth, LG){                  // m, Nukiyama-Tanasawa for water (CGS form); vth m/s, LG L/m3
  const v=vth*100, sigma=72, rho=1, mu=0.01;
  return (58600/v*Math.sqrt(sigma/rho) + 597*Math.pow(mu/Math.sqrt(sigma*rho),0.45)*Math.pow(LG,1.5))*1e-6;
}
function calvertPenetration(dp, vth, LG, rhop, f, T, P){   // Calvert infinite-throat venturi grade penetration
  const mu=airViscosity(T), dd=venturiDropSize(vth,LG), C=cunningham(dp,T,P);
  const K=dp*dp*vth*rhop*C/(9*mu*dd), x=K*f;
  const F=(-0.7 - x + 1.4*Math.log((x+0.7)/0.7) + 0.49/(0.7+x))/K;
  return Math.exp(2*(LG/1000)*vth*1000*dd/(55*mu)*F);
}

/* ---------- module definitions ---------- */
const modules = [
{
  id:"line", name:"Line Sizing", desc:"Velocity, Reynolds, pressure drop – liquid, or compressible isothermal gas",
  inputs:[
    ["phase","Phase","",{options:["Liquid","Gas"]}],
    ["Q","Volumetric flow (at inlet)","m3/h",50],
    ["D","Inside diameter","mm",102.3],
    ["L","Equivalent length","m",100],
    ["rho","Density (at inlet)","kg/m3",998],
    ["mu","Viscosity","cP",1.0],
    ["eps","Roughness","mm",0.045],
    ["P1","Inlet pressure (gas only)","kPa(a)",500],
  ],
  calc(v){
    const D=v.D/1000, A=Math.PI*D*D/4, u=v.Q/3600/A;
    const Re=v.rho*u*D/(v.mu/1000), f=frictionFactor(Re,v.eps/1000,D);
    const rho_u2=v.rho*u*u;
    const gas=v.phase==="Gas";
    const lim = gas ? [5,25] : [0.6,3.0];
    const flags=[];
    if(Re>=2300 && Re<4000) flags.push(["bad","Transitional flow (Re 2300–4000): friction factor uncertain, ±30% on dP."]);
    if(u<lim[0]) flags.push(["bad",`Velocity below typical ${lim[0]} m/s – line may be oversized.`]);
    else if(u>lim[1]) flags.push(["bad",`Velocity above typical ${lim[1]} m/s – erosion/noise risk.`]);
    else flags.push(["good","Velocity within typical range."]);
    if(!gas){
      const dP=f*(v.L/D)*v.rho*u*u/2;
      return {kpis:[
        ["Velocity",fmt(u),"m/s"],["Reynolds",fmt(Re,0),""],
        ["Friction factor",fmt(f,4),""],["Pressure drop",fmt(dP/1000,2),"kPa"],
        ["dP per 100 m",fmt(dP/1000/v.L*100,2),"kPa"],["rho·v²",fmt(rho_u2,0),"Pa"]
      ], flags, note:"Darcy-Weisbach with Colebrook-White friction factor."};
    }
    // Isothermal compressible flow: P1²-P2² = G²c²[fL/D + 2 ln(P1/P2)], c² = P1/rho1 (Z, T constant)
    const P1=v.P1*1000, G=v.rho*u, c=Math.sqrt(P1/v.rho), Pstar=G*c;   // Pstar: isothermal choke pressure
    const F=P2=>P1*P1-P2*P2-G*G*c*c*(f*v.L/D+2*Math.log(P1/P2));
    let P2=NaN;
    if(Pstar<P1 && F(Pstar)>=0){
      let lo=Pstar, hi=P1;
      for(let i=0;i<200;i++){ const m=(lo+hi)/2; if(F(m)>0) lo=m; else hi=m; }
      P2=(lo+hi)/2;
    } else flags.push(["bad","Choked flow: line cannot pass this flow – the gas reaches sonic velocity before the outlet. Increase diameter or inlet pressure."]);
    const dP=P1-P2, u2=u*P1/P2, rho2u2=v.rho*P2/P1*u2*u2;
    if(isFinite(P2)){
      if(u2/c>0.7) flags.push(["bad",`Outlet at ${fmt(u2/c*100,0)}% of isothermal sonic velocity – close to choking; adiabatic effects matter.`]);
      else if(dP/P1>0.4) flags.push(["bad",`Pressure drop is ${fmt(dP/P1*100,0)}% of inlet – consider splitting the line into sections with local temperatures.`]);
      if(rho2u2>6000) flags.push(["bad","rho·v² at outlet > 6000 Pa – check erosion/vibration limits."]);
    }
    return {kpis:[
      ["Inlet velocity",fmt(u),"m/s"],["Outlet velocity",fmt(u2),"m/s"],
      ["Reynolds",fmt(Re,0),""],["Friction factor",fmt(f,4),""],
      ["Outlet pressure",fmt(P2/1000,1),"kPa(a)"],["Pressure drop",fmt(dP/1000,2),"kPa"],
      ["dP / inlet P",fmt(dP/P1*100,1),"%"],["Outlet / sonic (isothermal)",fmt(u2/c,2),""],
      ["Mass flow",fmt(G*A*3600,0),"kg/h"],["rho·v² at outlet",fmt(rho2u2,0),"Pa"]
    ], flags, note:"Isothermal compressible flow (Z, T constant along the line; Re constant). Density and flow are at inlet conditions. For adiabatic high-velocity lines, results are slightly optimistic."};
  }
},
{
  id:"pump", name:"Pump Hydraulics", desc:"Differential head, shaft power and NPSH available",
  inputs:[
    ["Q","Flow","m3/h",50],["rho","Density","kg/m3",998],
    ["Ps","Suction vessel pressure","kPa(a)",101.3],["Pd","Discharge pressure","kPa(a)",500],
    ["zs","Suction static height","m",3],["zd","Discharge static height","m",10],
    ["hs","Suction line loss","m",0.5],["hd","Discharge line loss","m",4],
    ["T","Liquid temperature","°C",25],["Pv","Vapour pressure (0 = water)","kPa(a)",0],
    ["eta","Pump efficiency","%",70],
  ],
  calc(v){
    const pv = v.Pv>0 ? v.Pv : waterVapourPressure(v.T);
    const rg=v.rho*g;
    const Hs=v.Ps*1000/rg + v.zs - v.hs;
    const Hd=v.Pd*1000/rg + v.zd + v.hd;
    const H=Hd-Hs;
    const P=rg*(v.Q/3600)*H/(v.eta/100)/1000;
    const npsha=(v.Ps-pv)*1000/rg + v.zs - v.hs;
    const flags=[];
    if(!(v.Pv>0) && (v.T<0.01||v.T>T_CRIT)) flags.push(["bad","Temperature outside water saturation range – enter vapour pressure."]);
    flags.push(npsha<3?["bad","NPSHa below 3 m – check against vendor NPSHr + margin."]:["good","Compare NPSHa to NPSHr with ≥ 1 m or 1.3× margin."]);
    return {kpis:[
      ["Differential head",fmt(H,1),"m"],["Differential pressure",fmt(H*rg/1e5,2),"bar"],
      ["Hydraulic power",fmt(rg*(v.Q/3600)*H/1000,2),"kW"],["Shaft power",fmt(P,2),"kW"],
      ["NPSH available",fmt(npsha,2),"m"],["Vapour pressure",fmt(pv,2),"kPa(a)"]
    ], flags, note:"Static heights are liquid level / outlet relative to pump centreline (negative for suction lift)."};
  }
},
{
  id:"vsep", name:"Vertical Separator", desc:"Gas-liquid drum diameter (Souders-Brown) and height",
  inputs:[
    ["Qg","Gas flow (actual)","m3/h",3000],["rhog","Gas density","kg/m3",5],
    ["Ql","Liquid flow","m3/h",10],["rhol","Liquid density","kg/m3",850],
    ["K","Souders-Brown K","m/s",0.07],["tr","Liquid residence time","min",5],
  ],
  calc(v){
    const vmax=v.K*Math.sqrt((v.rhol-v.rhog)/v.rhog);
    const A=v.Qg/3600/vmax, D=Math.sqrt(4*A/Math.PI);
    const Dr=Math.ceil(D*10)/10, Ar=Math.PI*Dr*Dr/4;
    const hl=v.Ql/60*v.tr/Ar;
    const H=hl + 0.6 + Math.max(0.9, Dr) + 0.3; // liquid + inlet zone + disengagement + mist pad
    return {kpis:[
      ["Max gas velocity",fmt(vmax,2),"m/s"],["Min diameter",fmt(D,2),"m"],
      ["Selected diameter",fmt(Dr,1),"m"],["Liquid height",fmt(hl,2),"m"],
      ["Approx. T/T height",fmt(H,1),"m"],["L/D",fmt(H/Dr,1),""]
    ], flags:[(H/Dr<2||H/Dr>5)?["bad","L/D outside 2–5 – revisit K or residence time."]:["good","L/D within usual 2–5."]],
      note:"K ≈ 0.07 m/s with wire-mesh pad, 0.035–0.05 without. Height allowances are screening values."};
  }
},
{
  id:"hsep", name:"Horizontal Separator", desc:"Two-phase drum from droplet settling and liquid level bands",
  inputs:[
    ["Qg","Gas flow (actual)","m3/h",3000],["rhog","Gas density","kg/m3",5],["mug","Gas viscosity","cP",0.012],
    ["Ql","Liquid flow","m3/h",30],["rhol","Liquid density","kg/m3",850],
    ["dp","Droplet size to remove","µm",150],
    ["K","Re-entrainment K (gas over liquid)","m/s",0.15],
    ["th","Operating hold-up (LLL→NLL)","min",5],["ts","Surge time (NLL→HLL)","min",3],
    ["hLL","Low liquid level above bottom","m",0.3],
  ],
  calc(v){
    const vt=dropletVt(v.dp*1e-6,v.rhol,v.rhog,v.mug/1000);
    const vmax=v.K*Math.sqrt((v.rhol-v.rhog)/v.rhog);
    const Qg=v.Qg/3600, Vh=v.Ql/60*v.th, Vs=v.Ql/60*v.ts;
    const size=D=>{                       // shortest length for diameter D, searching HLL; or why D fails
      const hgMin=Math.max(0.3,0.2*D), A=Math.PI*D*D/4;
      const lo=v.hLL+0.15, hi=D-hgMin;
      if(hi<lo) return {fail:"Liquid (level bands)"};
      let bestL=null, why=null;
      for(let k=0;k<=60;k++){
        const HLL=lo+(hi-lo)*k/60, hg=D-HLL;
        const Ag=A-segmentArea(HLL,D), Aliq=segmentArea(HLL,D)-segmentArea(v.hLL,D);
        const ug=Qg/Ag; if(ug>vmax){ why=why||"Gas (re-entrainment)"; continue; }
        const Lliq=(Vh+Vs)/Aliq, Lgas=hg*ug/vt, L=Math.max(Lliq,Lgas,3*D);
        if(L>5*D){ why = Lliq>=Lgas ? "Liquid (hold-up)" : "Gas (droplet settling)"; continue; }
        if(!bestL||L<bestL.L) bestL={D,L,hg,HLL,ug,Lliq,Lgas,vol:A*L};
      }
      return bestL || {fail:why};
    };
    let best=null;
    for(let i=6;i<=160;i++){ const r=size(i*0.05); if(!r.fail && (!best||r.vol<best.vol)) best=r; }
    if(!best) return {kpis:[["Diameter","-","m"],["Effective length","-","m"]],
      flags:[["bad","No diameter up to 8 m meets all constraints with L/D 3–5. Check inputs, or use parallel vessels."]], note:""};
    const b=best, base=segmentArea(v.hLL,b.D);
    let lo=v.hLL, hi=b.HLL;                                             // NLL: band holding the operating hold-up
    for(let i=0;i<100;i++){ const m=(lo+hi)/2; if((segmentArea(m,b.D)-base)*b.L<Vh) lo=m; else hi=m; }
    const NLL=(lo+hi)/2;
    const smaller=b.D>0.3?size(Math.round((b.D-0.05)*100)/100):{fail:"Minimum diameter"};
    const gov = smaller.fail || (b.Lliq>=b.Lgas ? "Liquid (hold-up)" : "Gas (droplet settling)");
    const flags=[];
    if(v.dp>200) flags.push(["bad","Droplet size > 200 µm is coarse for gas-liquid separation; 100–150 µm is typical without a mist eliminator."]);
    if(b.ug>0.9*vmax) flags.push(["bad","Gas velocity within 10% of re-entrainment limit."]);
    if(!flags.length) flags.push(["good","Settling, liquid hold-up and re-entrainment all satisfied."]);
    return {kpis:[
      ["Diameter",fmt(b.D,2),"m"],["Effective length",fmt(b.L,2),"m"],
      ["Approx. T/T length",fmt(b.L+b.D,1),"m"],["L/D (effective)",fmt(b.L/b.D,2),""],
      ["Low liquid level",fmt(v.hLL,2),"m"],["Normal liquid level",fmt(NLL,2),"m"],
      ["High liquid level",fmt(b.HLL,2),"m"],["Gas space height",fmt(b.hg,2),"m"],
      ["Droplet settling velocity",fmt(vt,3),"m/s"],["Gas velocity",fmt(b.ug,2),"m/s"],
      ["Re-entrainment limit",fmt(vmax,2),"m/s"],["Governing",gov,""]
    ], flags, note:"Arnold & Stewart / GPSA method: droplet drag Cd = 24/Re + 3/√Re + 0.34; gas residence ≥ settling time across the gas space (≥ max(0.3 m, 0.2·D)); liquid bands LLL→NLL hold-up, NLL→HLL surge; smallest vessel volume with L/D 3–5, D in 50 mm steps. T/T ≈ effective length + D for inlet/outlet zones."};
  }
},
{
  id:"tank", name:"Tank Sizing", desc:"Diameter and height for a required working volume",
  inputs:[
    ["V","Working volume","m3",100],["HD","H/D ratio","",1.2],
    ["fb","Freeboard","%",10],["dead","Dead bottom","%",5],["rho","Liquid density","kg/m3",1000],
  ],
  calc(v){
    const Vg=v.V/(1-(v.fb+v.dead)/100);
    const D=Math.cbrt(4*Vg/(Math.PI*v.HD)), H=D*v.HD;
    return {kpis:[
      ["Gross volume",fmt(Vg,1),"m3"],["Diameter",fmt(D,2),"m"],
      ["Height",fmt(H,2),"m"],["Footprint",fmt(Math.PI*D*D/4,1),"m2"],
      ["Liquid mass",fmt(v.V*v.rho/1000,1),"t"],["Hydrostatic at base",fmt(v.rho*g*H/1000,1),"kPa"]
    ], flags:[], note:"Flat-bottom cylindrical tank. Round D and H to standard plate widths in detail design."};
  }
},
{
  id:"gas", name:"Gas Density", desc:"Ideal / real gas density and actual-to-normal flow",
  inputs:[
    ["P","Pressure","kPa(a)",101.325],["T","Temperature","°C",60],
    ["MW","Molecular weight","kg/kmol",28.96],["Z","Compressibility Z","",1],
    ["Qn","Flow at normal (0 °C, 1 atm)","Nm3/h",15000],
  ],
  calc(v){
    const Tk=v.T+273.15, rho=v.P*1000*v.MW/1000/(v.Z*R*Tk);
    const Qa=v.Qn*(101.325/v.P)*(Tk/273.15)*v.Z;
    return {kpis:[
      ["Density",fmt(rho,3),"kg/m3"],["Specific volume",fmt(1/rho,3),"m3/kg"],
      ["Actual flow",fmt(Qa,0),"m3/h"],["Mass flow",fmt(Qa*rho,0),"kg/h"],
      ["Molar flow",fmt(v.Qn/22.414,1),"kmol/h"],["Normal density",fmt(v.MW/22.414,3),"kg/Nm3"]
    ], flags:[], note:"rho = P·MW / (Z·R·T). For steam or dense gases enter Z from tables."};
  }
},
{
  id:"scrub", name:"Wet Scrubber", desc:"Predicted removal, recirculation, tower size, fan and running cost",
  inputs:[
    ["type","Configuration","",{options:["Spray tower","Packed bed","Venturi"]}],
    ["pol","Pollutant","",{options:["Particulate","Soluble gas"]}],
    ["Q","Gas flow (actual)","m3/h",17000],["T","Gas temperature","°C",60],["P","Gas pressure","kPa(a)",101.325],
    ["Cin","Inlet loading","mg/m3",2500],["eff","Target removal","%",95],
    ["LG","L/G ratio","L/m3",2.5],["head","Pump head","m",35],["etap","Pump efficiency","%",71],
    ["u","Tower superficial gas velocity","m/s",1.8],["Hp","Packing / contact height","m",3],
    ["vth","Venturi throat velocity","m/s",90],
    ["d50","Particle mass median diameter","µm",2],["sg","Particle geometric std. dev.","",2],
    ["rhop","Particle density","kg/m3",2000],["fC","Calvert f factor (0.25 hydrophobic – 0.5 hydrophilic)","",0.25],
    ["HOG","Height of a transfer unit (soluble gas)","m",0.5],
    ["dp","Gas-side pressure drop","Pa",1200],["etaf","Fan efficiency","%",78],
    ["hrs","Operating hours","h/yr",8000],["price","Electricity price","/kWh",0.12],
    ["mu","Makeup water (evap + bleed)","% of recirc",1.5],["wprice","Water price","/m3",1.5],
  ],
  calc(v){
    const typeK={"Spray tower":{dpMin:300,uMax:3,lgMin:1},"Packed bed":{dpMin:500,uMax:2.5,lgMin:1.5},"Venturi":{dpMin:2500,uMax:3,lgMin:0.7}}[v.type];
    const flags=[];
    let pred=null, extra=[];
    if(v.type==="Venturi" && v.pol==="Particulate"){
      const P=v.P||101.325, dd=venturiDropSize(v.vth,v.LG);
      const pt=d=>calvertPenetration(d,v.vth,v.LG,v.rhop,v.fC,v.T,P);
      let Pt;
      if(!(v.sg>1.0001)) Pt=pt(v.d50*1e-6);
      else { let s=0,w=0; const ls=Math.log(v.sg);
        for(let z=-5; z<=5.0001; z+=0.025){ const wz=Math.exp(-z*z/2); s+=wz*pt(v.d50*1e-6*Math.exp(z*ls)); w+=wz; }
        Pt=s/w; }
      pred=100*(1-Pt);
      const dPc=1000*v.vth*v.vth*v.LG/1000;
      extra=[["Venturi drop size",fmt(dd*1e6,0),"µm"],["Venturi dP (full accel.)",fmt(dPc,0),"Pa"]];
      if(v.vth<40||v.vth>150) flags.push(["bad","Throat velocity outside 40–150 m/s – Calvert model not calibrated there."]);
      if(v.dp<0.5*dPc) flags.push(["bad",`Entered gas-side dP is well below the ${fmt(dPc,0)} Pa needed to accelerate the liquid – fan power understated.`]);
    } else if(v.pol==="Soluble gas" && v.type!=="Venturi"){
      pred=100*(1-Math.exp(-v.Hp/v.HOG));
      if(v.type==="Spray tower" && v.HOG<1) flags.push(["bad","Spray tower HOG is typically 1.5–3 m; 0.3–0.8 m applies to packing."]);
    } else flags.push(["bad",`Removal not predicted for ${v.pol.toLowerCase()} in a ${v.type.toLowerCase()} – using the ${v.eff}% target.`]);
    const eff = pred ?? v.eff;
    if(pred!==null && pred<v.eff) flags.push(["bad",`Predicted removal ${fmt(pred,1)}% is below the ${v.eff}% target.`]);
    const load=v.Q*v.Cin/1e6;                       // kg/h
    const Qw=v.LG*v.Q/1000;                          // m3/h
    const Pp=1000*g*(Qw/3600)*v.head/(v.etap/100)/1000;
    const A=v.Q/3600/v.u, D=Math.sqrt(4*A/Math.PI);
    const Cout=v.Cin*(1-eff/100), NTU=-Math.log(1-eff/100);
    const Pf=v.Q/3600*v.dp/(v.etaf/100)/1000;
    const kW=Pp+Pf, energy=kW*v.hrs*v.price;
    const water=Qw*v.mu/100*v.hrs*v.wprice;
    if(v.dp<typeK.dpMin) flags.push(["bad",`${v.type}: pressure drop usually ≥ ${typeK.dpMin} Pa.`]);
    if(v.u>typeK.uMax) flags.push(["bad",`${v.type==="Venturi"?"Separator":v.type}: velocity above ~${typeK.uMax} m/s – flooding/carry-over risk.`]);
    if(v.LG<typeK.lgMin) flags.push(["bad",`${v.type}: L/G below ~${typeK.lgMin} L/m3 – poor wetting.`]);
    if(!flags.length) flags.push(["good","Inputs within typical range for "+v.type.toLowerCase()+"."]);
    return {kpis:[
      ["Predicted removal",pred===null?"-":fmt(pred,2),"%"],
      ["Pollutant load",fmt(load,2),"kg/h"],["Recirculation",fmt(Qw,1),"m3/h"],
      ["Pump power",fmt(Pp,2),"kW"],[v.type==="Venturi"?"Separator diameter":"Tower diameter",fmt(D,2),"m"],
      ["Contact volume",fmt(A*v.Hp,1),"m3"],["Outlet loading",fmt(Cout,1),"mg/m3"],
      ["Removed",fmt(load*eff/100,2),"kg/h"],["Transfer units",fmt(NTU,2),"NTU"],
      ...extra,
      ["Fan power",fmt(Pf,2),"kW"],["Energy cost",fmt(energy,0),"/yr"],
      ["Water cost",fmt(water,0),"/yr"],["Cost per 1000 m3",fmt((energy+water)/(v.Q*v.hrs)*1000,3),""]
    ], flags, note:"Venturi particulate: Calvert infinite-throat model, Nukiyama–Tanasawa drop size (water), Cunningham slip, Sutherland air viscosity, log-normal mass distribution. Soluble gas in packed bed / spray tower: η = 1 − exp(−Z/HOG), valid with negligible liquid back-pressure. Other cases use the target."};
  }
}
];


/* ---------- input help: what each input means and what changing it does ---------- */
const HELP = {
line:{
  phase:"Liquid: incompressible Darcy-Weisbach. Gas: compressible isothermal flow – also needs inlet pressure.",
  Q:"Flow at inlet conditions. Velocity rises in proportion; pressure drop rises roughly with flow squared.",
  D:"Pipe inside diameter (not nominal size). Larger D: velocity falls with D², pressure drop falls roughly with D⁵.",
  L:"Pipe length plus equivalent length of fittings and valves. Liquid pressure drop is proportional to it; gas rises faster near choking.",
  rho:"Density at inlet. Liquid: pressure drop scales with density. Gas: get it from the Gas Density calculator at the same pressure and temperature.",
  mu:"Dynamic viscosity (water ≈ 1 cP, gases ≈ 0.01–0.02 cP). Sets the Reynolds number; matters most in laminar or transitional flow.",
  eps:"Absolute wall roughness. Commercial steel 0.045 mm, plastic/drawn tube 0.0015 mm, old or cast iron 0.15–0.26 mm. Rougher pipe: higher friction in turbulent flow.",
  P1:"Gas only. Absolute pressure at the line inlet. Higher pressure with the same flow: smaller relative pressure drop and less risk of choking.",
},
pump:{
  Q:"Flow through the pump. Power rises in proportion. Line losses are entered separately, so update them if flow changes.",
  rho:"Liquid density. Converts pressures to metres of liquid; power scales with density.",
  Ps:"Absolute pressure in the suction vessel. Higher: more NPSH available and less differential head.",
  Pd:"Absolute pressure at the discharge destination. Higher: more head and power.",
  zs:"Liquid level above the pump centreline (negative for suction lift). Higher: more NPSH available, less head.",
  zd:"Height of the discharge outlet above the pump centreline. Higher: more head.",
  hs:"Friction loss in the suction line, in metres of liquid. Higher: less NPSH available, more head.",
  hd:"Friction loss in the discharge line, in metres of liquid (use Line Sizing). Higher: more head and power.",
  T:"Liquid temperature. Used for water vapour pressure when the vapour pressure input is 0. Hotter: lower NPSH available.",
  Pv:"Leave 0 for water (calculated from temperature). For other liquids enter vapour pressure at pumping temperature. Higher: lower NPSH available.",
  eta:"Pump efficiency (centrifugal typically 50–80%). Lower: more shaft power for the same duty.",
},
vsep:{
  Qg:"Gas flow at operating pressure and temperature. Diameter grows with the square root of flow.",
  rhog:"Gas density at operating conditions. Denser gas: lower allowable velocity, larger diameter.",
  Ql:"Liquid flow. Liquid height grows with liquid flow × residence time.",
  rhol:"Liquid density. Bigger liquid–gas density difference: higher allowable gas velocity, smaller diameter.",
  K:"Souders-Brown factor. ≈0.07 m/s with a wire-mesh pad, 0.035–0.05 without. Higher K: smaller vessel but more liquid carry-over risk.",
  tr:"Liquid residence time. Longer: taller vessel. Typically 2–5 min; more for foaming or degassing service.",
},
hsep:{
  Qg:"Gas flow at operating conditions. More gas: larger diameter (re-entrainment) or longer vessel (droplet settling).",
  rhog:"Gas density at operating conditions. Denser gas: slower droplet settling and lower re-entrainment limit.",
  mug:"Gas viscosity, typically 0.01–0.02 cP. Higher: slower droplet settling, longer vessel when settling governs.",
  Ql:"Liquid flow. More liquid: larger liquid section for the same hold-up and surge times.",
  rhol:"Liquid density. Bigger density difference: faster droplet settling.",
  dp:"Smallest droplet the gas section must remove. 100–150 µm is typical without a mist eliminator. Smaller: slower settling, longer vessel.",
  K:"Limits gas velocity over the liquid surface so liquid is not picked up again. Lower: larger diameter.",
  th:"Operating hold-up time between low and normal liquid level. Longer: more liquid volume, larger vessel.",
  ts:"Surge time between normal and high liquid level. Longer: more liquid volume, larger vessel.",
  hLL:"Low liquid level above the vessel bottom, set by level instrument and outlet nozzle. Higher: less usable liquid volume in a given vessel.",
},
tank:{
  V:"Volume you need to use between minimum and maximum working levels.",
  HD:"Height-to-diameter ratio. Higher: narrower, taller tank with higher pressure at the base.",
  fb:"Freeboard above maximum level, as % of gross volume. Higher: bigger tank for the same working volume.",
  dead:"Volume below the outlet that cannot be pumped out, as % of gross volume. Higher: bigger tank.",
  rho:"Liquid density. Sets liquid mass and base pressure; does not change the dimensions.",
},
gas:{
  P:"Absolute pressure. Density rises in proportion; actual flow falls in proportion.",
  T:"Gas temperature. Hotter: lower density and higher actual flow (both in proportion to absolute temperature).",
  MW:"Molecular weight. Air 28.96, natural gas ≈17–19, steam 18.02, CO₂ 44.01. Density is proportional to it.",
  Z:"Compressibility factor: 1 for ideal gas, below 1 for most gases at high pressure. Density is inversely proportional to Z.",
  Qn:"Flow at normal conditions (0 °C, 1 atm). Converted to actual flow at the pressure and temperature above.",
},
scrub:{
  type:"Scrubber type. Decides which removal model applies and the typical-range checks.",
  pol:"Particulate (dust, fume, mist) or soluble gas (HCl, NH₃, SO₂ into alkaline liquid). Decides which removal model applies.",
  Q:"Gas flow at actual conditions. Sets tower diameter, liquid recirculation and fan power.",
  T:"Gas temperature. In the venturi model, hotter gas is more viscous, which slightly lowers particle removal.",
  P:"Absolute gas pressure. Affects particle slip in the venturi model (small effect near atmospheric).",
  Cin:"Pollutant concentration entering. Scales load and outlet concentration; does not change removal efficiency.",
  eff:"Required removal. Used for the outlet when removal is not predicted; otherwise the prediction is checked against it.",
  LG:"Liquid-to-gas ratio. Higher: better wetting and higher venturi removal, but more pump power.",
  head:"Pump head including spray-nozzle pressure. Pump power is proportional to it.",
  etap:"Pump efficiency. Lower: more pump power.",
  u:"Gas velocity in the empty tower (for a venturi: in the separator after it). Higher: smaller tower, more flooding/carry-over risk. Spray ≤3 m/s, packed ≤2.5 m/s.",
  Hp:"Packing or contact height. For soluble gas, removal rises with height – each HOG of height is one transfer unit.",
  vth:"Gas velocity in the venturi throat (40–150 m/s). Higher: finer droplets and higher removal, but pressure drop rises with velocity squared.",
  d50:"Mass median particle diameter. Venturi removal falls steeply below about 1 µm.",
  sg:"Spread of particle sizes. 1 = all the same size; 2–3 is typical for dust. Wider: more fines that escape and more coarse particles that are caught.",
  rhop:"Particle density. Heavier particles hit droplets more easily: higher removal.",
  fC:"Calvert's empirical factor: 0.25 for hydrophobic dust, about 0.5 for wettable or soluble particles. Higher: higher predicted removal.",
  HOG:"Height of one gas-phase transfer unit. Packing 0.3–0.8 m, spray tower 1.5–3 m. Lower: more removal per metre of height.",
  dp:"Gas-side pressure drop across the scrubber. Fan power is proportional to it.",
  etaf:"Fan efficiency. Lower: more fan power.",
  hrs:"Operating hours per year. Running costs are proportional to it.",
  price:"Electricity price per kWh, in your currency. Energy cost is proportional to it.",
  mu:"Make-up water for evaporation and bleed, as % of the recirculation flow. Water cost is proportional to it.",
  wprice:"Water price per m³, in your currency.",
},
};
modules.forEach(m=>{ m.help=HELP[m.id]||{}; });

const api={R,g,T_CRIT,fmt,segmentArea,dropletVt,airViscosity,cunningham,venturiDropSize,calvertPenetration,frictionFactor,waterVapourPressure,modules};
if(typeof module!=="undefined"&&module.exports) module.exports=api; else root.PK=api;
})(typeof window!=="undefined"?window:globalThis);
