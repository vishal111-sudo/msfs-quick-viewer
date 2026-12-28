'use strict';

// Which aircraft types belong to one family, so the library can show one card
// for the Boeing 737 rather than one per model.
//
// Keyed on ICAO type designators, a published standard, so any add-on of a
// listed type joins its family whoever made it. Only types whose name differs
// from the family's need listing: an unlisted designator groups its own.

const TYPES = {
  'Airbus A300': 'A306 A30B',
  'Airbus A310': 'A310',
  'Airbus A320 family': 'A318 A319 A320 A321 A19N A20N A21N',
  'Airbus A330': 'A332 A333 A337 A338 A339',
  'Airbus A340': 'A342 A343 A345 A346',
  'Airbus A350': 'A359 A35K',
  'Airbus A380': 'A388',
  'Airbus A220': 'BCS1 BCS3',
  'Boeing 707': 'B703',
  'Boeing 717': 'B712',
  'Boeing 727': 'B721 B722',
  'Boeing 737': 'B732 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B3XM',
  'Boeing 747': 'B741 B742 B743 B744 B748 B74S B74D B74R BLCF',
  'Boeing 757': 'B752 B753',
  'Boeing 767': 'B762 B763 B764',
  'Boeing 777': 'B772 B77L B773 B77W B778 B779',
  'Boeing 787': 'B788 B789 B78X',
  'McDonnell Douglas DC-8': 'DC85 DC86 DC87',
  'McDonnell Douglas DC-9': 'DC91 DC92 DC93 DC94 DC95',
  'McDonnell Douglas DC-10': 'DC10',
  'McDonnell Douglas MD-11': 'MD11',
  'McDonnell Douglas MD-80 / MD-90': 'MD81 MD82 MD83 MD87 MD88 MD90',
  'BAe 146 / Avro RJ': 'B461 B462 B463 RJ70 RJ85 RJ1H',
  'Bombardier CRJ': 'CRJ1 CRJ2 CRJ7 CRJ9 CRJX',
  'Embraer ERJ': 'E135 E145',
  'Embraer E-Jet': 'E170 E75L E75S E190 E195 E290 E295',
  'ATR 42 / 72': 'AT43 AT45 AT46 AT72 AT75 AT76',
  'De Havilland Canada Dash 8': 'DH8A DH8B DH8C DH8D',
  'BAe Jetstream': 'JS31 JS32 JS41',
  'Fokker 70 / 100': 'F70 F100',
  'Beechcraft Baron': 'BE55 BE58 B58T',
  'Beechcraft Bonanza': 'BE33 BE35 BE36 B36T',
  'Beechcraft King Air': 'BE9L BE9T BE10 BE20 BE30 B350',
  'Beechcraft Model 18': 'BE18',
  'Cessna 152': 'C150 C152',
  'Cessna 172': 'C172 C72R',
  'Cessna 182': 'C182 C82R C82S C82T',
  'Cessna Caravan': 'C208',
  'Cessna Citation Longitude': 'C700',
  'Cessna Citation X': 'C750',
  'Cessna CitationJet': 'C525 C25A C25B C25C C25M',
  'Cirrus SR20 / SR22': 'SR20 SR22 S22T',
  'Daher Kodiak': 'KODI',
  'Daher TBM': 'TBM7 TBM8 TBM9',
  'Diamond DA40': 'DA40',
  'Extra 300': 'E200 E300',
  'Learjet 35 / 45 / 60': 'LJ35 LJ45 LJ60',
  'Lockheed C-130 Hercules': 'C130 C30J',
  'Mooney M20': 'M20P M20T',
  'North American P-51 Mustang': 'P51',
  'North American T-6 Texan': 'T6',
  'Aero L-39 Albatros': 'L39',
  'Pilatus PC-6': 'PC6P PC6T',
  'Piper Cub': 'J3 PA11 PA18',
  'Piper PA-24 Comanche': 'PA24',
  'Piper PA-28': 'P28A P28B P28R P28S P28T P28U',
  'Piper PA-32': 'PA32 P32R P32T',
  'Piper PA-46': 'PA46 P46T',
  'Pitts Special': 'PTS1 PTS2 PTSS',
  'Supermarine Spitfire': 'SPIT',
  'Grumman F6F Hellcat': 'HCAT',
  'F/A-18 Hornet': 'F18 F18H F18S',
};

/**
 * Stock aircraft by package slug, for families with more than one member or a
 * member an add-on is likely to match. An entry covers its special editions.
 * These describe the sim's own encrypted packages, which nothing on disk can.
 */
const STOCK = {
  'Airbus A310': 'a310-300',
  'Airbus A320 family': 'a320neo a321',
  'Airbus A330': 'a330',
  'Airbus A380': 'a380',
  'ATR 42 / 72': 'atr',
  'Boeing 707': 'b707-320c',
  'Boeing 737': 'b737max',
  'Boeing 747': 'b7478i b747-lcf-dreamlifter b747-supertanker',
  'Boeing 787': 'b787-10',
  'Bombardier CRJ': 'crj',
  'Beechcraft Baron': 'baron-g58',
  'Beechcraft Bonanza': 'bonanza-g36 v35-bonanza',
  'Beechcraft King Air': 'kingair350 c90-gtx',
  'Beechcraft Model 18': 'd18s',
  'Cessna 152': 'c152',
  'Cessna 172': 'c172sp',
  'Cessna Caravan': '208b-grand-caravan-ex',
  'Cessna Citation Longitude': 'longitude',
  'Cessna Citation X': 'c750',
  'Cessna CitationJet': 'cj4',
  'Cirrus SR20 / SR22': 'sr22',
  'Daher TBM': 'tbm930',
  'Diamond DA40': 'da40-ng da40-tdi',
  'Extra 300': 'e330',
  'Aero L-39 Albatros': 'l39',
  'North American P-51 Mustang': 'p51d',
  'North American T-6 Texan': 't6',
  'Piper PA-28': 'archer pa28-236-dakota',
  'Pitts Special': 'pitts',
  'F/A-18 Hornet': 'fa18e',
  'Zivko Edge 540': 'edge540 edge540v2',
  'Savoia-Marchetti S.55': 'savoia-s55 savoia-s55x',
};

function invert(lists) {
  const byKey = {};
  for (const [family, text] of Object.entries(lists)) {
    for (const key of text.split(/\s+/)) byKey[key] = family;
  }
  return byKey;
}

module.exports = { BY_TYPE: invert(TYPES), BY_STOCK: invert(STOCK) };
