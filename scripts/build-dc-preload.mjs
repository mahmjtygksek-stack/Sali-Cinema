#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "dcChronologyPreloaded.ts");

const DOWNLOAD_IMAGES = process.env.DOWNLOAD_LOCAL_IMAGES === "1";
const POSTER_DIR = path.join(ROOT, "public", "dc", "posters");
const BACKDROP_DIR = path.join(ROOT, "public", "dc", "backdrops");

const MOVIE_LIMIT = Number(process.env.DC_MOVIE_LIMIT || 220);
const SERIES_LIMIT = Number(process.env.DC_SERIES_LIMIT || 180);
const MIN_VOTE_COUNT = Number(process.env.DC_MIN_VOTE_COUNT || 0);

const DELAY_MS = Number(process.env.DC_DETAIL_DELAY_MS || 90);

const DC_MOVIE_ENTRIES = [
  { title: "Superman and the Mole Men", mediaType: "movie", year: 1951 },
  { title: "Batman", mediaType: "movie", year: 1966 },
  { title: "Superman", mediaType: "movie", year: 1978 },
  { title: "Superman II", mediaType: "movie", year: 1980 },
  { title: "Swamp Thing", mediaType: "movie", year: 1982 },
  { title: "Superman III", mediaType: "movie", year: 1983 },
  { title: "Supergirl", mediaType: "movie", year: 1984 },
  { title: "Superman IV: The Quest for Peace", mediaType: "movie", year: 1987 },
  { title: "The Return of Swamp Thing", mediaType: "movie", year: 1989 },
  { title: "Batman", mediaType: "movie", year: 1989 },
  { title: "Batman Returns", mediaType: "movie", year: 1992 },
  { title: "Batman: Mask of the Phantasm", mediaType: "movie", year: 1993 },
  { title: "Batman Forever", mediaType: "movie", year: 1995 },
  { title: "Batman & Mr. Freeze: SubZero", mediaType: "movie", year: 1998 },
  { title: "Batman & Robin", mediaType: "movie", year: 1997 },
  { title: "Steel", mediaType: "movie", year: 1997 },
  { title: "Gen13", mediaType: "movie", year: 2000 },
  { title: "Batman Beyond: Return of the Joker", mediaType: "movie", year: 2000 },
  { title: "Road to Perdition", mediaType: "movie", year: 2002 },
  { title: "Catwoman", mediaType: "movie", year: 2004 },
  { title: "Constantine", mediaType: "movie", year: 2005 },
  { title: "Batman Begins", mediaType: "movie", year: 2005 },
  { title: "V for Vendetta", mediaType: "movie", year: 2006 },
  { title: "Superman Returns", mediaType: "movie", year: 2006 },
  { title: "Teen Titans: Trouble in Tokyo", mediaType: "movie", year: 2006 },
  { title: "The Batman vs. Dracula", mediaType: "movie", year: 2005 },
  { title: "Superman: Brainiac Attacks", mediaType: "movie", year: 2006 },
  { title: "Superman: Doomsday", mediaType: "movie", year: 2007 },
  { title: "Justice League: The New Frontier", mediaType: "movie", year: 2008 },
  { title: "The Dark Knight", mediaType: "movie", year: 2008 },
  { title: "Watchmen", mediaType: "movie", year: 2009 },
  { title: "Wonder Woman", mediaType: "movie", year: 2009 },
  { title: "Green Lantern: First Flight", mediaType: "movie", year: 2009 },
  { title: "Superman/Batman: Public Enemies", mediaType: "movie", year: 2009 },
  { title: "The Losers", mediaType: "movie", year: 2010 },
  { title: "Jonah Hex", mediaType: "movie", year: 2010 },
  { title: "Justice League: Crisis on Two Earths", mediaType: "movie", year: 2010 },
  { title: "Batman: Under the Red Hood", mediaType: "movie", year: 2010 },
  { title: "Superman/Batman: Apocalypse", mediaType: "movie", year: 2010 },
  { title: "All-Star Superman", mediaType: "movie", year: 2011 },
  { title: "Green Lantern", mediaType: "movie", year: 2011 },
  { title: "Green Lantern: Emerald Knights", mediaType: "movie", year: 2011 },
  { title: "Batman: Year One", mediaType: "movie", year: 2011 },
  { title: "Justice League: Doom", mediaType: "movie", year: 2012 },
  { title: "Superman vs. The Elite", mediaType: "movie", year: 2012 },
  { title: "The Dark Knight Rises", mediaType: "movie", year: 2012 },
  { title: "Batman: The Dark Knight Returns, Part 1", mediaType: "movie", year: 2012 },
  { title: "Batman: The Dark Knight Returns, Part 2", mediaType: "movie", year: 2013 },
  { title: "Superman: Unbound", mediaType: "movie", year: 2013 },
  { title: "Man of Steel", mediaType: "movie", year: 2013 },
  { title: "Justice League: The Flashpoint Paradox", mediaType: "movie", year: 2013 },
  { title: "JLA Adventures: Trapped in Time", mediaType: "movie", year: 2014 },
  { title: "Justice League: War", mediaType: "movie", year: 2014 },
  { title: "Son of Batman", mediaType: "movie", year: 2014 },
  { title: "Batman: Assault on Arkham", mediaType: "movie", year: 2014 },
  { title: "Justice League: Throne of Atlantis", mediaType: "movie", year: 2015 },
  { title: "Batman vs. Robin", mediaType: "movie", year: 2015 },
  { title: "Justice League: Gods and Monsters", mediaType: "movie", year: 2015 },
  { title: "Batman Unlimited: Animal Instincts", mediaType: "movie", year: 2015 },
  { title: "Batman Unlimited: Monster Mayhem", mediaType: "movie", year: 2015 },
  { title: "Lego DC Comics Super Heroes: Justice League vs. Bizarro League", mediaType: "movie", year: 2015 },
  { title: "Lego DC Comics Super Heroes: Justice League: Attack of the Legion of Doom!", mediaType: "movie", year: 2015 },
  { title: "Batman: Bad Blood", mediaType: "movie", year: 2016 },
  { title: "Batman v Superman: Dawn of Justice", mediaType: "movie", year: 2016 },
  { title: "Justice League vs. Teen Titans", mediaType: "movie", year: 2016 },
  { title: "Batman: The Killing Joke", mediaType: "movie", year: 2016 },
  { title: "Suicide Squad", mediaType: "movie", year: 2016 },
  { title: "Batman Unlimited: Mechs vs. Mutants", mediaType: "movie", year: 2016 },
  { title: "Lego DC Comics Super Heroes: Justice League: Gotham City Breakout", mediaType: "movie", year: 2016 },
  { title: "Justice League Dark", mediaType: "movie", year: 2017 },
  { title: "The Lego Batman Movie", mediaType: "movie", year: 2017 },
  { title: "Teen Titans: The Judas Contract", mediaType: "movie", year: 2017 },
  { title: "Wonder Woman", mediaType: "movie", year: 2017 },
  { title: "Batman and Harley Quinn", mediaType: "movie", year: 2017 },
  { title: "Batman vs. Two-Face", mediaType: "movie", year: 2017 },
  { title: "Justice League", mediaType: "movie", year: 2017 },
  { title: "Batman: Gotham by Gaslight", mediaType: "movie", year: 2018 },
  { title: "Suicide Squad: Hell to Pay", mediaType: "movie", year: 2018 },
  { title: "The Death of Superman", mediaType: "movie", year: 2018 },
  { title: "Teen Titans Go! To the Movies", mediaType: "movie", year: 2018 },
  { title: "The Death and Return of Superman", mediaType: "movie", year: 2019 },
  { title: "Reign of the Supermen", mediaType: "movie", year: 2019 },
  { title: "Justice League vs. the Fatal Five", mediaType: "movie", year: 2019 },
  { title: "Batman vs. Teenage Mutant Ninja Turtles", mediaType: "movie", year: 2019 },
  { title: "Batman: Hush", mediaType: "movie", year: 2019 },
  { title: "Wonder Woman: Bloodlines", mediaType: "movie", year: 2019 },
  { title: "Joker", mediaType: "movie", year: 2019 },
  { title: "Superman: Red Son", mediaType: "movie", year: 2020 },
  { title: "Justice League Dark: Apokolips War", mediaType: "movie", year: 2020 },
  { title: "Superman: Man of Tomorrow", mediaType: "movie", year: 2020 },
  { title: "Batman: Death in the Family", mediaType: "movie", year: 2020 },
  { title: "Wonder Woman 1984", mediaType: "movie", year: 2020 },
  { title: "Batman: Soul of the Dragon", mediaType: "movie", year: 2021 },
  { title: "Zack Snyder's Justice League", mediaType: "movie", year: 2021 },
  { title: "Justice Society: World War II", mediaType: "movie", year: 2021 },
  { title: "Batman: The Long Halloween, Part One", mediaType: "movie", year: 2021 },
  { title: "The Suicide Squad", mediaType: "movie", year: 2021 },
  { title: "Batman: The Long Halloween, Part Two", mediaType: "movie", year: 2021 },
  { title: "Injustice", mediaType: "movie", year: 2021 },
  { title: "Catwoman: Hunted", mediaType: "movie", year: 2022 },
  { title: "The Batman", mediaType: "movie", year: 2022 },
  { title: "DC League of Super-Pets", mediaType: "movie", year: 2022 },
  { title: "Green Lantern: Beware My Power", mediaType: "movie", year: 2022 },
  { title: "Batman and Superman: Battle of the Super Sons", mediaType: "movie", year: 2022 },
  { title: "Black Adam", mediaType: "movie", year: 2022 },
  { title: "Legion of Super-Heroes", mediaType: "movie", year: 2023 },
  { title: "Shazam! Fury of the Gods", mediaType: "movie", year: 2023 },
  { title: "Batman: The Doom That Came to Gotham", mediaType: "movie", year: 2023 },
  { title: "Justice League x RWBY: Super Heroes & Huntsmen, Part One", mediaType: "movie", year: 2023 },
  { title: "The Flash", mediaType: "movie", year: 2023 },
  { title: "Justice League: Warworld", mediaType: "movie", year: 2023 },
  { title: "Blue Beetle", mediaType: "movie", year: 2023 },
  { title: "Justice League x RWBY: Super Heroes & Huntsmen, Part Two", mediaType: "movie", year: 2023 },
  { title: "Merry Little Batman", mediaType: "movie", year: 2023 },
  { title: "Aquaman and the Lost Kingdom", mediaType: "movie", year: 2023 },
  { title: "Justice League: Crisis on Infinite Earths Part One", mediaType: "movie", year: 2024 },
  { title: "Justice League: Crisis on Infinite Earths Part Two", mediaType: "movie", year: 2024 },
  { title: "Justice League: Crisis on Infinite Earths Part Three", mediaType: "movie", year: 2024 },
  { title: "Watchmen: Chapter I", mediaType: "movie", year: 2024 },
  { title: "Joker: Folie à Deux", mediaType: "movie", year: 2024 },
  { title: "Watchmen: Chapter II", mediaType: "movie", year: 2024 },
  { title: "Superman", mediaType: "movie", year: 2025 },
  { title: "DC Showcase: The Spectre", mediaType: "movie", year: 2010 },
  { title: "DC Showcase: Jonah Hex", mediaType: "movie", year: 2010 },
  { title: "DC Showcase: Green Arrow", mediaType: "movie", year: 2010 },
  { title: "Superman/Shazam!: The Return of Black Adam", mediaType: "movie", year: 2010 },
  { title: "DC Showcase: Catwoman", mediaType: "movie", year: 2011 },
  { title: "DC Showcase: Sgt. Rock", mediaType: "movie", year: 2019 },
  { title: "DC Showcase: Death", mediaType: "movie", year: 2019 },
  { title: "DC Showcase: The Phantom Stranger", mediaType: "movie", year: 2020 },
  { title: "DC Showcase: Adam Strange", mediaType: "movie", year: 2020 },
  { title: "Constantine: The House of Mystery", mediaType: "movie", year: 2022 },
  { title: "Kamandi: The Last Boy on Earth!", mediaType: "movie", year: 2021 },
  { title: "The Losers", mediaType: "movie", year: 2021 },
  { title: "Blue Beetle", mediaType: "movie", year: 2006 },
  { title: "Batman Ninja", mediaType: "movie", year: 2018 },
  { title: "Batman Ninja vs. Yakuza League", mediaType: "movie", year: 2025 },
  { title: "Scooby-Doo! & Batman: The Brave and the Bold", mediaType: "movie", year: 2018 },
  { title: "Batman and Me", mediaType: "movie", year: 2020 },
  { title: "Batman: Strange Days", mediaType: "movie", year: 2014 },
  { title: "DC Super Hero Girls: Hero of the Year", mediaType: "movie", year: 2016 },
  { title: "DC Super Hero Girls: Intergalactic Games", mediaType: "movie", year: 2017 },
  { title: "DC Super Hero Girls: Legends of Atlantis", mediaType: "movie", year: 2018 },
  { title: "DC Super Hero Girls: Super Hero High", mediaType: "movie", year: 2016 },
  { title: "Teen Titans Go! See Space Jam", mediaType: "movie", year: 2021 },
  { title: "Teen Titans Go! & DC Super Hero Girls: Mayhem in the Multiverse", mediaType: "movie", year: 2022 },
  { title: "Merry Little Batman", mediaType: "movie", year: 2023 },
  { title: "Batman and Superman: Battle of the Super Sons", mediaType: "movie", year: 2022 },
  { title: "Legion of Super-Heroes", mediaType: "movie", year: 2023 },
  { title: "Catwoman: Hunted", mediaType: "movie", year: 2022 },
  { title: "Injustice", mediaType: "movie", year: 2021 },
  { title: "Superman: Man of Tomorrow", mediaType: "movie", year: 2020 },
  { title: "Justice Society: World War II", mediaType: "movie", year: 2021 },
  { title: "Justice League: Gods and Monsters Chronicles", mediaType: "movie", year: 2015 },
  { title: "Batman: Gotham Knight", mediaType: "movie", year: 2008 },
  { title: "Batman: Mystery of the Batwoman", mediaType: "movie", year: 2003 },
  { title: "Chase Me", mediaType: "movie", year: 2003 },
  { title: "Justice League: Secret Origins", mediaType: "movie", year: 2001 },
  { title: "Justice League: Starcrossed", mediaType: "movie", year: 2004 },
  { title: "Static Shock: The Big Leagues", mediaType: "movie", year: 2002 },
  { title: "A History of Violence", mediaType: "movie", year: 2005 },
  { title: "The League of Extraordinary Gentlemen", mediaType: "movie", year: 2003 },
  { title: "RED", mediaType: "movie", year: 2010 },
  { title: "RED 2", mediaType: "movie", year: 2013 },
  { title: "The Kitchen", mediaType: "movie", year: 2019 },
];

const DC_SERIES_ENTRIES = [
  { title: "Adventures of Superman", mediaType: "show", year: 1952 },
  { title: "Batman", mediaType: "show", year: 1966 },
  { title: "The Adventures of Batman", mediaType: "show", year: 1968 },
  { title: "Aquaman", mediaType: "show", year: 1967 },
  { title: "The Superman/Aquaman Hour of Adventure", mediaType: "show", year: 1967 },
  { title: "Super Friends", mediaType: "show", year: 1973 },
  { title: "The New Adventures of Batman", mediaType: "show", year: 1977 },
  { title: "Wonder Woman", mediaType: "show", year: 1975 },
  { title: "The All-New Super Friends Hour", mediaType: "show", year: 1977 },
  { title: "Challenge of the Super Friends", mediaType: "show", year: 1978 },
  { title: "The World's Greatest Super Friends", mediaType: "show", year: 1979 },
  { title: "Super Friends", mediaType: "show", year: 1980 },
  { title: "The Super Powers Team: Galactic Guardians", mediaType: "show", year: 1985 },
  { title: "Superboy", mediaType: "show", year: 1988 },
  { title: "Swamp Thing", mediaType: "show", year: 1990 },
  { title: "The Flash", mediaType: "show", year: 1990 },
  { title: "Human Target", mediaType: "show", year: 1992 },
  { title: "Batman: The Animated Series", mediaType: "show", year: 1992 },
  { title: "Lois & Clark: The New Adventures of Superman", mediaType: "show", year: 1993 },
  { title: "The New Batman Adventures", mediaType: "show", year: 1997 },
  { title: "Superman: The Animated Series", mediaType: "show", year: 1996 },
  { title: "Batman Beyond", mediaType: "show", year: 1999 },
  { title: "Static Shock", mediaType: "show", year: 2000 },
  { title: "The Zeta Project", mediaType: "show", year: 2001 },
  { title: "Smallville", mediaType: "show", year: 2001 },
  { title: "Justice League", mediaType: "show", year: 2001 },
  { title: "Birds of Prey", mediaType: "show", year: 2002 },
  { title: "Teen Titans", mediaType: "show", year: 2003 },
  { title: "Justice League Unlimited", mediaType: "show", year: 2004 },
  { title: "Krypto the Superdog", mediaType: "show", year: 2005 },
  { title: "The Batman", mediaType: "show", year: 2004 },
  { title: "Legion of Super Heroes", mediaType: "show", year: 2006 },
  { title: "Batman: The Brave and the Bold", mediaType: "show", year: 2008 },
  { title: "Human Target", mediaType: "show", year: 2010 },
  { title: "Young Justice", mediaType: "show", year: 2010 },
  { title: "Green Lantern: The Animated Series", mediaType: "show", year: 2011 },
  { title: "Arrow", mediaType: "show", year: 2012 },
  { title: "Teen Titans Go!", mediaType: "show", year: 2013 },
  { title: "Gotham", mediaType: "show", year: 2014 },
  { title: "The Flash", mediaType: "show", year: 2014 },
  { title: "Constantine", mediaType: "show", year: 2014 },
  { title: "iZombie", mediaType: "show", year: 2015 },
  { title: "Vixen", mediaType: "show", year: 2015 },
  { title: "Supergirl", mediaType: "show", year: 2015 },
  { title: "DC's Legends of Tomorrow", mediaType: "show", year: 2016 },
  { title: "Lucifer", mediaType: "show", year: 2016 },
  { title: "Powerless", mediaType: "show", year: 2017 },
  { title: "Freedom Fighters: The Ray", mediaType: "show", year: 2017 },
  { title: "Black Lightning", mediaType: "show", year: 2018 },
  { title: "Krypton", mediaType: "show", year: 2018 },
  { title: "Titans", mediaType: "show", year: 2018 },
  { title: "Constantine: City of Demons", mediaType: "show", year: 2018 },
  { title: "Doom Patrol", mediaType: "show", year: 2019 },
  { title: "Swamp Thing", mediaType: "show", year: 2019 },
  { title: "Pennyworth", mediaType: "show", year: 2019 },
  { title: "Harley Quinn", mediaType: "show", year: 2019 },
  { title: "Watchmen", mediaType: "show", year: 2019 },
  { title: "Batwoman", mediaType: "show", year: 2019 },
  { title: "Stargirl", mediaType: "show", year: 2020 },
  { title: "Superman & Lois", mediaType: "show", year: 2021 },
  { title: "Sweet Tooth", mediaType: "show", year: 2021 },
  { title: "Y: The Last Man", mediaType: "show", year: 2021 },
  { title: "Naomi", mediaType: "show", year: 2022 },
  { title: "Peacemaker", mediaType: "show", year: 2022 },
  { title: "DMZ", mediaType: "show", year: 2022 },
  { title: "The Sandman", mediaType: "show", year: 2022 },
  { title: "Gotham Knights", mediaType: "show", year: 2023 },
  { title: "My Adventures with Superman", mediaType: "show", year: 2023 },
  { title: "Dead Boy Detectives", mediaType: "show", year: 2024 },
  { title: "The Penguin", mediaType: "show", year: 2024 },
  { title: "Creature Commandos", mediaType: "show", year: 2024 },
  { title: "Batman: Caped Crusader", mediaType: "show", year: 2024 },
  { title: "Kite Man: Hell Yeah!", mediaType: "show", year: 2024 },
  { title: "Justice League Action", mediaType: "show", year: 2016 },
  { title: "DC Super Hero Girls", mediaType: "show", year: 2015 },
  { title: "DC Super Hero Girls", mediaType: "show", year: 2019 },
  { title: "Beware the Batman", mediaType: "show", year: 2013 },
  { title: "The New Adventures of Superman", mediaType: "show", year: 1966 },
  { title: "The Adventures of Superboy", mediaType: "show", year: 1966 },
  { title: "Shazam!", mediaType: "show", year: 1974 },
  { title: "The Secrets of Isis", mediaType: "show", year: 1975 },
  { title: "The Flash", mediaType: "show", year: 1967 },
  { title: "The Joker's Playhouse", mediaType: "show", year: 2015 },
  { title: "DC Nation Shorts", mediaType: "show", year: 2012 },
  { title: "The Sandman", mediaType: "show", year: 2022 },
  { title: "Preacher", mediaType: "show", year: 2016 },
  { title: "Lucifer", mediaType: "show", year: 2016 },
  { title: "The Boys Presents: Diabolical", mediaType: "show", year: 2022 },
  { title: "The Boys", mediaType: "show", year: 2019 },
  { title: "Gen V", mediaType: "show", year: 2023 },
  { title: "Dead Boy Detectives", mediaType: "show", year: 2024 },
  { title: "Constantine: City of Demons", mediaType: "show", year: 2018 },
  { title: "The New Adventures of Superman", mediaType: "show", year: 1966 },
  { title: "The Adventures of Superboy", mediaType: "show", year: 1966 },
  { title: "Plastic Man Comedy/Adventure Show", mediaType: "show", year: 1979 },
  { title: "Ruby-Spears Superman", query: ["Superman"], mediaType: "show", year: 1988 },
  { title: "Justice League Action", mediaType: "show", year: 2016 },
  { title: "DC Super Friends", mediaType: "show", year: 2015 },
  { title: "Batman Unlimited", mediaType: "show", year: 2015 },
  { title: "LEGO Batman", mediaType: "show", year: 2008 },
  { title: "Lego DC Comics Super Heroes", mediaType: "show", year: 2015 },
  { title: "DC's Legends of Tomorrow", mediaType: "show", year: 2016 },
  { title: "Arrow: Blood Rush", mediaType: "show", year: 2013 },
  { title: "The Flash: Chronicles of Cisco", mediaType: "show", year: 2016 },
  { title: "Gotham Stories", mediaType: "show", year: 2016 },
  { title: "Vixen: The Movie", mediaType: "show", year: 2017 },
  { title: "Freedom Fighters: The Ray", mediaType: "show", year: 2017 },
  { title: "Deathstroke: Knights & Dragons", mediaType: "show", year: 2020 },
  { title: "Batman: Black and White", mediaType: "show", year: 2008 },
  { title: "Superman Red Son", mediaType: "show", year: 2009 },
  { title: "The Sandman: Dream of a Thousand Cats", mediaType: "show", year: 2022 },
  { title: "The Boys Presents: Varsity", mediaType: "show", year: 2023 },
  { title: "Mad", mediaType: "show", year: 2010 },
  { title: "The Plastic Man Comedy/Adventure Show", mediaType: "show", year: 1979 },
  { title: "Superman", mediaType: "show", year: 1988 },
  { title: "The Kid Super Power Hour with Shazam!", mediaType: "show", year: 1981 },
  { title: "Amethyst: Princess of Gemworld", mediaType: "show", year: 2013 },
  { title: "Super Best Friends Forever", mediaType: "show", year: 2012 },
];

const DC_CHRONOLOGY_ENTRIES = [
  { title: "Wonder Woman", mediaType: "movie", year: 2017 },
  { title: "Wonder Woman 1984", mediaType: "movie", year: 2020 },
  { title: "Man of Steel", mediaType: "movie", year: 2013 },
  { title: "Batman v Superman: Dawn of Justice", mediaType: "movie", year: 2016 },
  { title: "Suicide Squad", mediaType: "movie", year: 2016 },
  { title: "Justice League", mediaType: "movie", year: 2017 },
  { title: "Zack Snyder's Justice League", mediaType: "movie", year: 2021 },
  { title: "Aquaman", mediaType: "movie", year: 2018 },
  { title: "Shazam!", mediaType: "movie", year: 2019 },
  { title: "Birds of Prey", query: ["Birds of Prey", "Birds of Prey and the Fantabulous Emancipation of One Harley Quinn"], mediaType: "movie", year: 2020 },
  { title: "The Suicide Squad", mediaType: "movie", year: 2021 },
  { title: "Peacemaker", mediaType: "show", year: 2022, runtime: "Max" },
  { title: "Black Adam", mediaType: "movie", year: 2022 },
  { title: "Shazam! Fury of the Gods", mediaType: "movie", year: 2023 },
  { title: "The Flash", mediaType: "movie", year: 2023 },
  { title: "Blue Beetle", mediaType: "movie", year: 2023 },
  { title: "Aquaman and the Lost Kingdom", mediaType: "movie", year: 2023 },
  { title: "Creature Commandos", mediaType: "show", year: 2024, runtime: "Max" },
  { title: "Superman", mediaType: "movie", year: 2025 }
];

function readToken() {
  const envToken = process.env.VITE_TMDB_TOKEN || process.env.TMDB_TOKEN;
  if (envToken) return envToken.trim();

  try {
    const envPath = path.join(ROOT, ".env.local");
    const envContent = fsSync.readFileSync(envPath, "utf8");
    return envContent
      .split(/\r?\n/)
      .map((line) => line.match(/^\s*(?:VITE_TMDB_TOKEN|TMDB_TOKEN)\s*=\s*(.+?)\s*$/)?.[1])
      .find(Boolean)
      ?.replace(/^["']|["']$/g, "")
      ?.trim() || "";
  } catch {
    return "";
  }
}

const TOKEN = readToken();

if (!TOKEN) {
  console.error("TMDb token bulunamadı. .env.local içine VITE_TMDB_TOKEN=... koy.");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalize(value = "") {
  return value.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9ğüşıöç]+/gi, " ").replace(/\s+/g, " ").trim();
}

function slugify(value = "item") {
  return normalize(value).replace(/\s+/g, "-") || "item";
}

function runtimeFromMinutes(minutes) {
  if (!minutes) return "DC";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}s ${String(m).padStart(2, "0")}dk` : `${m}dk`;
}

function queriesFor(entry) {
  const extra = Array.isArray(entry.query) ? entry.query : entry.query ? [entry.query] : [];
  return [entry.title, entry.displayTitle, ...extra].filter(Boolean).filter((query, index, list) => list.indexOf(query) === index);
}

async function tmdb(pathname, params = {}) {
  const url = new URL(`${TMDB_API_BASE}${pathname}`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      accept: "application/json"
    }
  });

  if (!response.ok) throw new Error(`${response.status} ${response.statusText} ${url.pathname}`);
  return response.json();
}

async function downloadImage(remoteUrl, localFile, publicUrl) {
  if (!remoteUrl) return "";
  const response = await fetch(remoteUrl);
  if (!response.ok) return remoteUrl;

  await fs.mkdir(path.dirname(localFile), { recursive: true });
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(localFile, buffer);

  return publicUrl;
}

async function searchEntry(entry) {
  const searchKind = entry.mediaType === "show" ? "tv" : "movie";

  for (const query of queriesFor(entry)) {
    const baseParams = {
      query,
      include_adult: "false",
      language: "tr-TR",
      page: 1
    };

    const yearKey = searchKind === "movie" ? "primary_release_year" : "first_air_date_year";
    const withYear = entry.year
      ? await tmdb(`/search/${searchKind}`, { ...baseParams, [yearKey]: entry.year })
      : null;

    const pool = [
      ...(withYear?.results || []),
      ...((await tmdb(`/search/${searchKind}`, baseParams)).results || [])
    ];

    const wanted = queriesFor(entry).map(normalize);

    const exact =
      pool.find((item) => wanted.includes(normalize(item.title || item.name || ""))) ||
      pool.find((item) => wanted.includes(normalize(item.original_title || item.original_name || ""))) ||
      pool[0];

    if (exact?.id) return exact;

    await sleep(DELAY_MS);
  }

  return null;
}

async function buildEntry(entry, index) {
  const found = await searchEntry(entry);
  const kind = entry.mediaType === "show" ? "tv" : "movie";
  const detail = found?.id ? await tmdb(`/${kind}/${found.id}`, { language: "tr-TR" }) : null;

  if (!detail?.id) return null;
  if (!detail?.poster_path) return null;
  if ((detail.vote_count || 0) < MIN_VOTE_COUNT) return null;

  const isMovie = kind === "movie";
  const title = entry.displayTitle || detail.title || detail.name || entry.title;
  const originalTitle = detail.original_title || detail.original_name || detail.title || detail.name || entry.title;
  const date = detail.release_date || detail.first_air_date || "";
  const slug = `${String(index + 1).padStart(3, "0")}-${slugify(originalTitle)}`;

  const posterRemote = detail.poster_path ? `${TMDB_IMAGE_BASE}/w500${detail.poster_path}` : "";
  const backdropRemote = detail.backdrop_path ? `${TMDB_IMAGE_BASE}/w1280${detail.backdrop_path}` : posterRemote;

  let posterUrl = posterRemote;
  let backdropUrl = backdropRemote;

  if (DOWNLOAD_IMAGES) {
    posterUrl = await downloadImage(posterRemote, path.join(POSTER_DIR, `${slug}.jpg`), `/dc/posters/${slug}.jpg`);
    backdropUrl = await downloadImage(backdropRemote, path.join(BACKDROP_DIR, `${slug}.jpg`), `/dc/backdrops/${slug}.jpg`);
  }

  return {
    id: `dc-preload-${kind}-${slug}`,
    tmdbId: detail.id,
    title,
    originalTitle,
    type: isMovie ? "movie" : "show",
    year: date ? Number(date.slice(0, 4)) : entry.year || 0,
    genres: detail.genres?.map((genre) => genre.name) || ["DC", isMovie ? "Film" : "Dizi"],
    rating: Number((detail.vote_average || 0).toFixed(1)),
    runtime: entry.runtime || (isMovie ? runtimeFromMinutes(detail.runtime) : (detail.number_of_seasons ? `${detail.number_of_seasons} Sezon` : "DC")),
    overview: detail.overview || `${title}, DC seçkisinde yer alan içeriklerden biridir.`,
    backdropUrl,
    posterUrl,
    studio: "dc_studios",
    cast: [],
    backdropGradient: "from-blue-950/55 via-zinc-950/95 to-black",
    mediaSource: "DC",
    isPopular: true,
    isFeatured: index < 12,
    popularityScore: 10000 - index
  };
}

async function buildList(entries, label, limit) {
  console.log(`${label}: ${entries.length} başlık taranıyor, limit ${limit}`);
  const items = [];
  const seen = new Set();

  for (let index = 0; index < entries.length; index += 1) {
    if (items.length >= limit) break;

    const entry = entries[index];

    try {
      const item = await buildEntry(entry, items.length);

      if (!item) {
        console.warn(`[${index + 1}/${entries.length}] SKIP ${entry.title}`);
        continue;
      }

      const key = item.tmdbId ? `tmdb-${item.tmdbId}` : normalize(item.originalTitle || item.title);
      if (seen.has(key)) {
        console.warn(`[${index + 1}/${entries.length}] DUP ${item.title}`);
        continue;
      }

      seen.add(key);
      items.push(item);
      console.log(`[${items.length}/${limit}] ${item.title}`);
    } catch (error) {
      console.warn(`[${index + 1}/${entries.length}] SKIP ${entry.title}: ${error.message}`);
    }

    await sleep(DELAY_MS);
  }

  return items;
}

const movieItems = await buildList(DC_MOVIE_ENTRIES, "DC Filmleri", MOVIE_LIMIT);
const seriesItems = await buildList(DC_SERIES_ENTRIES, "DC Dizileri", SERIES_LIMIT);
const chronologyItems = await buildList(DC_CHRONOLOGY_ENTRIES, "DC Kronoloji", 50);

const output = `/**
 * AUTO-GENERATED by scripts/build-dc-preload.mjs
 * Manual large DC catalog. Do not edit by hand.
 */
import { Media } from "./types";

export const DC_MOVIES_PRELOADED: Media[] = ${JSON.stringify(movieItems, null, 2)};

export const DC_SERIES_PRELOADED: Media[] = ${JSON.stringify(seriesItems, null, 2)};

export const DC_CHRONOLOGY_PRELOADED: Media[] = ${JSON.stringify(chronologyItems, null, 2)};

export const DC_PRELOADED: Media[] = [...DC_MOVIES_PRELOADED, ...DC_SERIES_PRELOADED];
`;

await fs.writeFile(OUT_FILE, output, "utf8");

console.log(`\nYazıldı: ${path.relative(ROOT, OUT_FILE)}`);
console.log(`Film: ${movieItems.length} • Dizi: ${seriesItems.length} • Kronoloji: ${chronologyItems.length}`);



