import type { DB } from "../client";
import { cities, type Province } from "../schema";

// Major cities first in the checkout dropdown; the rest alphabetically.
const MAJOR: Array<[string, Province]> = [
  ["Karachi", "Sindh"],
  ["Lahore", "Punjab"],
  ["Islamabad", "Islamabad Capital Territory"],
  ["Rawalpindi", "Punjab"],
  ["Faisalabad", "Punjab"],
  ["Multan", "Punjab"],
  ["Peshawar", "Khyber Pakhtunkhwa"],
  ["Quetta", "Balochistan"],
  ["Hyderabad", "Sindh"],
  ["Gujranwala", "Punjab"],
  ["Sialkot", "Punjab"],
];

const OTHERS: Record<Province, string[]> = {
  Punjab: [
    "Ahmedpur East", "Arifwala", "Attock", "Bahawalnagar", "Bahawalpur", "Bhakkar", "Burewala",
    "Chakwal", "Chiniot", "Chishtian", "Daska", "Dera Ghazi Khan", "Gojra", "Gujrat", "Hafizabad",
    "Haroonabad", "Hasilpur", "Jampur", "Jaranwala", "Jhang", "Jhelum", "Kamalia", "Kasur",
    "Khanewal", "Khanpur", "Khushab", "Kot Addu", "Layyah", "Lodhran", "Mandi Bahauddin",
    "Mian Channu", "Mianwali", "Muridke", "Muzaffargarh", "Narowal", "Okara", "Pakpattan",
    "Rahim Yar Khan", "Rajanpur", "Sadiqabad", "Sahiwal", "Sargodha", "Sheikhupura",
    "Shujabad", "Toba Tek Singh", "Vehari", "Wah Cantonment", "Wazirabad",
  ],
  Sindh: [
    "Badin", "Dadu", "Ghotki", "Jacobabad", "Kandhkot", "Khairpur", "Kotri", "Larkana",
    "Mirpur Khas", "Moro", "Nawabshah", "Sanghar", "Shikarpur", "Sukkur", "Tando Adam",
    "Tando Allahyar", "Thatta", "Umerkot",
  ],
  "Khyber Pakhtunkhwa": [
    "Abbottabad", "Bannu", "Batkhela", "Charsadda", "Chitral", "Dera Ismail Khan", "Haripur",
    "Kohat", "Mansehra", "Mardan", "Mingora", "Nowshera", "Swabi", "Timergara",
  ],
  Balochistan: ["Chaman", "Gwadar", "Hub", "Khuzdar", "Loralai", "Sibi", "Turbat", "Zhob"],
  "Islamabad Capital Territory": [],
  "Gilgit-Baltistan": ["Gilgit", "Hunza", "Skardu"],
  "Azad Jammu and Kashmir": ["Bagh", "Bhimber", "Kotli", "Mirpur", "Muzaffarabad", "Rawalakot"],
};

export const CITY_SEED: Array<{ name: string; province: Province; sortOrder: number }> = [
  ...MAJOR.map(([name, province], i) => ({ name, province, sortOrder: i })),
  ...Object.entries(OTHERS).flatMap(([province, names]) =>
    names.map((name) => ({ name, province: province as Province, sortOrder: 100 })),
  ),
];

// Idempotent: existing cities (and admin edits to them) are left alone.
// Chunked to <= 10 rows per INSERT (7 params/row = 70) so bound parameters stay under DO SQLite's 100-param limit.
export function seedCities(db: DB, now = Date.now()): void {
  const CHUNK_SIZE = 10;
  for (let i = 0; i < CITY_SEED.length; i += CHUNK_SIZE) {
    const batch = CITY_SEED.slice(i, i + CHUNK_SIZE);
    db.insert(cities)
      .values(batch.map((c) => ({ ...c, createdAt: now, updatedAt: now })))
      .onConflictDoNothing()
      .run();
  }
}
