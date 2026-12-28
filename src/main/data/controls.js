'use strict';

// What the pilot holds in the real aircraft, for telling someone with both a
// yoke and a flight stick which one to set up.
//
//   yoke       a control wheel or column
//   stick      a stick between the knees
//   sidestick  a stick at the side
//   sideyoke   a handle at the side that slides and turns (Cirrus)
//   cyclic     a helicopter's
//   none       flown some other way: burner, weight shift, steering lines
//
// Only types this is known for are listed. Leave a doubtful one out: it then
// shows as Unknown, which is better than sending someone to the wrong hardware.

const KINDS = ['yoke', 'stick', 'sidestick', 'sideyoke', 'cyclic', 'none'];

/** By ICAO type designator, so any add-on of the type is covered. */
const TYPES = {
  yoke: `
    A306 A30B A310 A3ST
    B703 B712 B721 B722 B732 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B3XM
    B741 B742 B743 B744 B748 B74S BLCF B752 B753 B762 B763 B764 B772 B77L B773 B77W B788 B789 B78X
    DC3 DC4 DC6 DC7 DC85 DC86 DC87 DC91 DC93 DC94 DC95 DC10 MD11 MD81 MD82 MD83 MD87 MD88 MD90 L101 CONC
    F27 F50 F70 F100 B461 B462 B463 RJ70 RJ85 RJ1H
    CRJ1 CRJ2 CRJ7 CRJ9 CRJX E110 E120 E135 E145 E170 E75L E75S E190 E195 E290 E295 E50P E55P
    AT43 AT45 AT46 AT72 AT75 AT76 DH8A DH8B DH8C DH8D SF34 SB20 JS31 JS32 JS41 D228 D328 L410 SC7 C212 CN35
    AN2 AN12 AN24 AN26 A124 A225 IL62 IL76 IL86 T134 T154 T204 YK40 C130 C30J
    DHC2 DHC3 DHC4 DHC5 DHC6 DHC7 BN2P P68 CL2T G21 U16 C46 JU52 B17 B24 B25 B26 LANC P38
    C150 C152 C170 C172 C175 C177 C180 C182 C185 C190 C195 C205 C206 C207 C208 C210
    C303 C310 C320 C335 C336 C337 C340 C402 C404 C406 C408 C414 C421 C425 C441
    C500 C501 C510 C525 C25A C25B C25C C25M C550 C551 C560 C56X C650 C680 C68A C700 C750
    BE17 BE18 BE33 BE35 BE36 BE40 BE55 BE58 B58T BE60 BE65 BE76 BE99 BE9L BE9T BE10 BE20 BE30 B350 B190
    P28A P28B P28R P28S P28T P28U PA24 PA27 PA30 PA31 PA32 P32R P32T PA34 PA38 PA44 PA46 P46T
    M20P M20T AA5 TB20 TB21 TOBA TRIN TBM7 TBM8 TBM9 PC12 PC24 KODI MU2 P180
    CL30 CL35 CL60 GL5T GLEX GLF4 GLF5 GLF6 FA10 FA20 FA50 F900 F2TH H25B LJ35 LJ45 LJ60`,
  sidestick: `
    A318 A319 A320 A321 A19N A20N A21N A332 A333 A337 A338 A339 A342 A343 A345 A346 A359 A35K A388 A400
    BCS1 BCS3 E545 E550 SU95 C919 FA6X FA7X FA8X GA5C GA6C GA7C GL7T COL3 COL4 F16 F22 F35`,
  sideyoke: 'SR20 SR22 S22T SF50',
  stick: `
    DV20 DA40 DA42 DA50 DA62 DR40 E200 E300 PTS1 PTS2 PTSS CP10 C188 AT3T AT5T AT8T PC6P PC6T PC7 PC9 PC21
    T6 TEX2 P51 P40 P47 HCAT CORS ZERO SPIT HURI MOSQ ME09 FW19 T33 T38 F86 A4 A10 F4 F5 F14 F15 F18 F18H F18S F104
    HAWK HUNT VAMP HARR MG21 MG29 SU27 L29 L39 EUFI RFAL MIR2 C17
    J3 PA11 PA18 BL8 HUSK DH82 ST75 YK50 YK52 SU26 VL3 PIVI PISI RV4 RV6 RV7 RV8 RV9 RV10 RV12 RV14`,
  cyclic: `
    A139 AS32 AS50 B06 B407 B429 B47G EC20 EC30 EC35 G2CA H47 H500 H60 R22 R44 R66 UH1`,
};

/**
 * Stock aircraft by package slug. An entry covers its special editions too:
 * `p51d` answers for `p51d-reno-voodoo`. These describe the sim's own
 * encrypted packages, which nothing on disk can.
 */
const STOCK = {
  yoke: `
    208b-grand-caravan-ex a310-300 aero45 an225 antonov2 archer atr b707-320c b737max b747-lcf-dreamlifter
    b747-supertanker b7478i b787-10 baron-g58 bonanza-g36 c152 c172sp c185f-skywagon c195-businessliner
    c207-stationair-ii c404-titan c408-skycourier c46 c47 c750 c90-gtx cg4a cj4 cl415 crj d17-staggerwing d18s dc3
    dhc2 dhc4-caribou dhc6 dornier-doj dornier-dox fokker-vii ford-trimotor fw200 g-21 grumman-albatross
    hughes-h4-hercules junkers-f13 junkers-ju52 kingair350 latecoere-631 longitude mu2 pa28-236-dakota pc12-ngx
    pc24 saab-340 savoia-s55 savoia-s55x seastar skyship600 skyvan stratoliner tbm930 v35-bonanza`,
  sidestick: 'a320neo a321 a330 a380 a400m belugaxl c400-corvalis jetson-one joby volocity',
  sideyoke: 'sf50 sr22',
  stick: `
    a10c at802 boom-xb1 c17 c188-agtruck cap10c cap4 cgs-hawk-arrow-ii da40-ng da40-tdi da62 dg1001-e dr400 dracox
    dv20 e330 edge540 edge540v2 fa18e flightdesignct geebee-r2 geebee-z icon jn4 l39 ls8 magni-m24 mxs nxcub p51d
    pilatus-pc6 pipistrel pitts s12g saab17 savage-cub savage-shockultra spirit-of-st-louis t6 taurus-m vl3 xcub`,
  cyclic: 'ah225 aircrane bell407 bell47j cabri-g2 ch47d ec135 h125 r66 uh1h',
  none: 'flydoo hotairballoon skyrascal wright-flyer',
};

function invert(lists) {
  const byKey = {};
  for (const [kind, text] of Object.entries(lists)) {
    for (const key of text.split(/\s+/).filter(Boolean)) byKey[key] = kind;
  }
  return byKey;
}

module.exports = { KINDS, BY_TYPE: invert(TYPES), BY_STOCK: invert(STOCK) };
