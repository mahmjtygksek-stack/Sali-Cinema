import path from 'node:path';
import { PersonalMediaLibrary } from '../personal-media.mjs';
const library = new PersonalMediaLibrary(path.join(process.env.APPDATA, 'sali-cinema', 'data', 'personal-media.json'));
const folder = 'C:/Users/PC/Downloads/Cars_II_2011_Rus_Video_BDRemux/BDMV';
const result = await library.register(folder, true);
console.log(JSON.stringify({ added: result.added, items: library.list().map(({ title, bytes }) => ({ title, bytes })) }));
