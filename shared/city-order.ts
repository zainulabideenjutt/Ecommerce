// Geographic sorting for Pakistani checkout cities:
// 1. Lahore (pinned first)
// 2. Islamabad (pinned second)
// 3. Remaining cities sorted by Haversine distance from Lahore, then alphabetically.

const LAHORE_LAT = 31.5204;
const LAHORE_LNG = 74.3587;

const CITY_COORDS: Record<string, readonly [number, number]> = {
  // Major cities
  Lahore: [31.5204, 74.3587],
  Islamabad: [33.6844, 73.0479],
  Rawalpindi: [33.5651, 73.0169],
  Faisalabad: [31.4504, 73.135],
  Multan: [30.1575, 71.5249],
  Peshawar: [34.0151, 71.5249],
  Quetta: [30.1798, 66.975],
  Hyderabad: [25.396, 68.3578],
  Gujranwala: [32.1877, 74.1945],
  Sialkot: [32.4945, 74.5229],
  Karachi: [24.8607, 67.0011],

  // Punjab
  "Ahmedpur East": [29.1436, 71.2598],
  Arifwala: [30.2906, 73.0657],
  Attock: [33.766, 72.3609],
  Bahawalnagar: [29.9987, 73.2536],
  Bahawalpur: [29.3956, 71.6836],
  Bhakkar: [31.6253, 71.0657],
  Burewala: [30.1667, 72.65],
  Chakwal: [32.9328, 72.863],
  Chiniot: [31.72, 72.9789],
  Chishtian: [29.7971, 72.8577],
  Daska: [32.3297, 74.35],
  "Dera Ghazi Khan": [30.0489, 70.6455],
  Gojra: [31.1493, 72.6832],
  Gujrat: [32.5731, 74.075],
  Hafizabad: [32.0709, 73.688],
  Haroonabad: [29.61, 73.1389],
  Hasilpur: [29.6922, 72.5457],
  Jampur: [29.6424, 70.5951],
  Jaranwala: [31.3342, 73.4194],
  Jhang: [31.2781, 72.3317],
  Jhelum: [32.9425, 73.7257],
  Kamalia: [30.7271, 72.6461],
  Kasur: [31.1179, 74.4408],
  Khanewal: [30.3017, 71.9321],
  Khanpur: [28.6453, 70.6567],
  Khushab: [32.2967, 72.3525],
  "Kot Addu": [30.4691, 70.967],
  Layyah: [30.9613, 70.939],
  Lodhran: [29.5405, 71.6336],
  "Mandi Bahauddin": [32.5861, 73.4917],
  "Mian Channu": [30.4407, 72.3568],
  Mianwali: [32.5839, 71.537],
  Muridke: [31.802, 74.255],
  Muzaffargarh: [30.0703, 71.1933],
  Narowal: [32.102, 74.873],
  Okara: [30.8081, 73.4458],
  Pakpattan: [30.341, 73.3866],
  "Rahim Yar Khan": [28.4202, 70.2952],
  Rajanpur: [29.1035, 70.325],
  Sadiqabad: [28.3062, 70.1307],
  Sahiwal: [30.6682, 73.1114],
  Sargodha: [32.0836, 72.6711],
  Sheikhupura: [31.7131, 73.9783],
  Shujabad: [29.8809, 71.2934],
  "Toba Tek Singh": [30.9713, 72.4827],
  Vehari: [30.0445, 72.3556],
  "Wah Cantonment": [33.7715, 72.7511],
  Wazirabad: [32.4432, 74.12],

  // Sindh
  Badin: [24.656, 68.837],
  Dadu: [26.7329, 67.7763],
  Ghotki: [28.006, 69.3161],
  Jacobabad: [28.2819, 68.4376],
  Kandhkot: [28.2439, 69.1823],
  Khairpur: [27.5295, 68.7592],
  Kotri: [25.3657, 68.3083],
  Larkana: [27.559, 68.212],
  "Mirpur Khas": [25.5276, 69.0159],
  Moro: [26.6632, 67.9999],
  Nawabshah: [26.2442, 68.41],
  Sanghar: [26.0466, 68.9481],
  Shikarpur: [27.9571, 68.6379],
  Sukkur: [27.7052, 68.8574],
  "Tando Adam": [25.7682, 68.662],
  "Tando Allahyar": [25.4605, 68.7195],
  Thatta: [24.7461, 67.9243],
  Umerkot: [25.3616, 69.7362],

  // Khyber Pakhtunkhwa
  Abbottabad: [34.1688, 73.2215],
  Bannu: [32.9889, 70.6027],
  Batkhela: [34.6178, 71.9725],
  Charsadda: [34.1482, 71.7406],
  Chitral: [35.8518, 71.7864],
  "Dera Ismail Khan": [31.8314, 70.9019],
  Haripur: [33.9946, 72.9341],
  Kohat: [33.5889, 71.4429],
  Mansehra: [34.3313, 73.198],
  Mardan: [34.1989, 72.0231],
  Mingora: [34.7795, 72.3626],
  Nowshera: [34.0153, 71.9747],
  Swabi: [34.1202, 72.4698],
  Timergara: [34.8266, 71.8442],

  // Balochistan
  Chaman: [30.921, 66.4597],
  Gwadar: [25.1216, 62.3254],
  Hub: [25.0558, 66.8908],
  Khuzdar: [27.812, 66.611],
  Loralai: [30.3705, 68.598],
  Sibi: [29.543, 67.8773],
  Turbat: [26.0031, 63.0544],
  Zhob: [31.3417, 69.4486],

  // Gilgit-Baltistan
  Gilgit: [35.9208, 74.308],
  Hunza: [36.3167, 74.65],
  Skardu: [35.2971, 75.6333],

  // Azad Jammu and Kashmir
  Bagh: [33.9803, 73.7747],
  Bhimber: [32.9746, 74.0785],
  Kotli: [33.5184, 73.9022],
  Mirpur: [33.1478, 73.7518],
  Muzaffarabad: [34.37, 73.4711],
  Rawalakot: [33.8578, 73.7604],
};

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function cityDistanceRank(name: string): number {
  const normalized = name.trim().toLowerCase();
  if (normalized === "lahore") return -2;
  if (normalized === "islamabad") return -1;
  const coords = CITY_COORDS[name.trim()];
  if (!coords) return Number.POSITIVE_INFINITY;
  return haversineKm(LAHORE_LAT, LAHORE_LNG, coords[0], coords[1]);
}

export function sortStoreCities<T extends { name: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => {
    const rankDiff = cityDistanceRank(a.name) - cityDistanceRank(b.name);
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name);
  });
}
