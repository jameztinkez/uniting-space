# To do

Every idea for Uniting Space, so none get lost. Finished things move to the bottom.

## Needed for go-live

- [ ] Ask somebody who follows the faith to read the Vrindavan stories before go-live
- [ ] Try the dialogue tool with a real Claude account (it has only been tested with a stand-in)
- [ ] Search the trademark registers for Uniting Space (UK IPO, EUIPO, USPTO; classes 9 and 41). A web search on 22 December 2026 found no game, company or trademark of that name

## Next: Android

- [ ] Decide the app's permanent name on Google Play, which can never change once it is there. It is `io.github.jameztinkez.unitingspace` for now
- [ ] Make the key that signs the real app, and keep it safe and private. Without it nobody can update the app
- [ ] The store page: pictures, a description, an age rating and a privacy policy
- [ ] Check Google's rules about content from other players before the app offers their systems
- [ ] Decide who puts it on Google Play. A new personal account has to have 12 people test it for 14 days first. An account for a registered company should not need that, but needs a D-U-N-S number and proof of the company's details, some of which show on the store page. Check Google's rules again before signing up

## After version 1

Ideas we are still thinking about. Nothing here gets built until James says so.

- [ ] Bandits that are harder in some systems than in others, but never too hard to beat. Suggested: easy near the start and harder further out, shown on the galaxy map before you go, with better loot where they are harder
- [ ] Still to decide: whether the title of the game changes, or stays Uniting Space with a dedication on the front screen
- [ ] Race tracks out in space, entered at a space station. They would fly just like the ones on planets, and only appear when the race loads. Ideas: around a black hole, through a ship graveyard, inside the Dyson sphere. Suggested: about three to start with, rather than one for every system
- [ ] Race tracks in the designer, so that players can make their own
- [ ] Still to decide: whether any race is flown in your own ship. So far everybody borrows a racer, and losing costs nothing
- [ ] A match in Stadium: push a giant ball into the other side's goal with your ship

## Phones and tablets

One game for everything: the same website notices a touch screen and shows touch controls. Apps for the shops come last, and are the same game in a wrapper. The controls for phones are built. What is left:

- [ ] Try the tilting on a real phone, and on the Kindle again. It did nothing there on 24 December 2026, most likely because Kindles have no gyroscope. The game now uses the movement sensor when that happens, and settings has a tilt sensitivity slider
- [ ] Try more tablets. James played on a Kindle running LineageOS on 24 December 2026 and it worked surprisingly well, with the bigger screen a plus
- [ ] Plainer graphics for slower tablets, if they turn out to need it. The Kindle managed without
- [ ] See how it runs on more phones, iPhones included. A Pixel 9 ran the website well on 23 December 2026
- [ ] Game controllers, which would work on computers too
- [ ] Let players add it to their home screen, so that it opens like an app and works without the internet
- [ ] Perhaps an app for iPhone and iPad after that. Check Apple's rules about our licence first
- [ ] Designing solar systems stays on computers to begin with

## Making money from it

- [ ] Decide how it earns: a free Android version with adverts, and a paid one without. Adverts when travelling through wormholes, not on every trip, and perhaps some that players choose to watch for a reward
- [ ] Set up a Google Play account, a privacy policy, and asking players' consent for adverts
- [ ] Have a lawyer read `CONTRIBUTING.md` before taking code from anyone else

## Multiplayer: escort duels

Players never fight each other directly. Each has an escort of companion ships, flown by the computer.

The rules are built, against computer pilots. What is left is meeting real people:

- [ ] A small online service, so that players in the same system can meet and challenge each other
- [ ] Protect the people playing: nobody ever sees another player's IP address. Browsers only talk to our service, never straight to each other, so no direct WebRTC links
- [ ] Still to decide: where the service runs, and how players talk (ready-made phrases to begin with, or free typing with blocking and reporting)
- [ ] Perhaps: challenge the saved escort of a player who is not online
- [ ] A league table shared by everybody
- [ ] Companions must only ever be bought with money earned in the game

## Later

- [ ] Fly together in real time
- [ ] Chat, perhaps through Discord or IRC
- [ ] Link solar systems through friends
- [ ] In the designer: write small talk and stories with Claude's help

## Done

- [x] Tried the app on a real phone. James played it on a Pixel 9 on 24 December 2026, and it plays like a professional game
- [x] Race weapons are on the left on phones, beside the air brake and the boost, so the steering thumb no longer hides them
- [x] Phones no longer crawl in Vrindavan and after leaving it. The game was preparing all 27 systems next door at once, and now prepares the nearest three, one at a time
- [x] A first Android app: the whole game inside it, so it plays without the internet, with the whole screen, the back button, and saved games you can bring over from the website
- [x] The Close button on the maps and the journal shows the key that opened them, since Esc also leaves full screen
- [x] One-handed boost and equipment in a race: ` boosts, right beside 1 to 4, while the other hand steers with the arrow keys and brakes with the down arrow. The old keys still work
- [x] Collectables and mines are easy to tell apart in a race: a green arrow bobs over whatever you can collect, and a dropped mine is a spiky black ball in a red striped ring on the road
- [x] Races on the map: a chequered flag on the solar system, planet and galaxy maps wherever you have found a race, or somebody pointed one out, with how well you did and a button to fly back to it
- [x] Nothing blocks the view on any race track: a mountain on The Tea Round, arches on The Chariot Race and beams on The Stolen Light used to stick through the road. In a race with both direction keys down, the one pressed last counts
- [x] Four more race tracks, which makes nine, used by ten races and chases. The Chariot Race, at The High Ground on Casus in The Quarrel: an arena, an aqueduct and equipment to throw. The Tea Round, at The Tea Balloon on Cirrus in Fairweather: round a giant teacup, some of it upside down. The Golden Frog, at Cacao Landing on Ceiba in The Long Count: get away from the Looters through the jungle. The Stolen Light, at Low Tide on Saltmere in Lantern Reach: catch a Toll Keeper on a road over the sea. Each has a story and paint to win
- [x] Music in space and in races, made in code like the rest of the sound. Every system has a tune of its own in the style of its theme, it speeds up when somebody attacks, and races get the same style in a hurry. It has its own switch (the `;` key, or in the settings) and its own volume, so that people can listen to their own
- [x] A showroom at every station, with each ship turning round so that you can look at it first. Four new ones to buy (a rocket, a flying saucer, a fighter with crossed wings and a manta ray) and two to win in stories (a hawk and a ladybird). They only change how your ship looks
- [x] Bandits that fly five different kinds of ship
- [x] The drawing in the inventory shows the ship you are really flying
- [x] A journal of what you have heard, read and seen, beside the maps: a page for each system, with a button to fly to whatever was mentioned. Hidden things keep only the hint until you find them. Games from before it fill it in from what they remember
- [x] Everything in the game can be heard about from somebody. All ten races and chases, every named place, every hidden object and every system that is not a secret come up in conversation, and a test makes sure that it stays that way
- [x] People can point somewhere out: its name goes on the map and it becomes the target
- [x] Two stories about racing: The Sheriff’s Hat, in First Light, and The Sticker Collection, in The Narrows, with paint for the racer at the end. Players can put races in their own stories
- [x] Two chases, flown like races, with whatever you have saved from them. Stop, Thief!, at Copperhead on Ochre in First Light: stay close behind Slippery Pete until your beam pulls him in. The Soup Run, at Kettle on Hearth in Long Winter: get Ivo home before the Frostbitten pull you in. Pick up to four kinds of equipment to take, and what you don’t use comes back. Rockets and missiles fly backwards at whoever is behind you. Each has a paint to win
- [x] Two anti-gravity tracks, with loops and corkscrews. The Coil, entered at Cold Corner on Anvil in The Foundry, runs over a sea of melted metal and has equipment to use. The Garland, entered at Cowbell Corner on Gokul in Vrindavan, is a five-petal flower above the clouds, with no weapons. Each has a paint to win
- [x] Paint for your racer: twenty-two kinds, with chequers, embers, a lion’s mane, prayer flags, building bricks and more. Ten are won in races and chases, and the rest at the end of the second story in a system. Stories finished before this count too. Pick one at an outpost with a race
- [x] Racing equipment, in a second race at Front Row called The Scramble: shields, mines, rockets, homing missiles, nukes, cloaks and EMPs to collect on the track. Four slots, up to 3 of a kind or 1 nuke, used with keys 1 to 4 or buttons on a phone. Everybody starts with none, and what you finish with goes into your stockpile. The Grandstand Cup stays free of weapons
- [x] The first race: The Grandstand Cup, entered at Front Row, on Grandstand in The Narrows. Three laps against seven rivals in a borrowed racer, with a track, physics and scenery of its own. Slide into bends on the air brake, then boost to cancel the slide and shoot out straight. In the air you can fly over the walls, turn, and boost the way you point. Missing the track, or hitting the cliff or a building, costs 2 seconds
- [x] On phones, tap the speed slider to stop, and tap it again to carry on at the last speed
- [x] On phones, hold the laser button to fire, or choose in the settings to have a tap keep them firing
- [x] Controls for phones: drag to steer, tilt to slide, a speed slider with reverse, buttons for the rest, and a tap to pick an enemy or a place. Computers keep the controls and screens they had
- [x] Tilting on tablets without a gyroscope, a tilt sensitivity slider, and a message in settings when a device can't tell how it is tilted
- [x] The game asks much less of the computer, so laptops stay cooler, and there is a setting to save power
- [x] A key to hide everything but the gauges, a number key for torpedoes, and looking around freely while the autopilot flies
- [x] Choose your own keys, with up to three for each thing. In a race the equipment is also on right Ctrl, / ' and #, for playing with the right hand
- [x] Steering a race with the keys ignores small knocks of the mouse
- [x] Racing on phones: help with steering (off, some or lots) that follows the bends and does most on the air brake, steering that answers the thumb at once, no tilting unless you ask for it, less to draw, steadier sound, a setting for simpler races, and one to show the frame rate
- [x] Lighter flying on phones: distant planets and suns drawn with fewer pieces on everything, and less smoothing and glow on touch screens
- [x] Better planets. Air that thickens with distance and has its own colours in every system, five giant sights to find on each planet, lamps that lead from one to the next, birds, a hidden find, bad weather that turns you back at the edge, and a map with the real hills and seas on it
- [x] The game is online, at https://jameztinkez.github.io/uniting-space/
- [x] Save your game to a file on your computer, and load it back, there or on another computer
- [x] Vrindavan, the Krishna system: a lotus of light in the middle of the galaxy, with a thread and a door to every other system. Its stories are about the Bhagavad Gita, and about how everything is connected. Nobody fights there
- [x] A wise story in every system, next to the ones that were there already: mindfulness in Lotus Rise, being brave in Leo, love and fun in Youw Velkome, fair play in Stadium, joy in the Toy Box, and one for everywhere else
- [x] A story step for being still, with a ring to breathe with. Players can use it in their own stories
- [x] Proper breathing exercises for being still, a different one in each of the 14 places: box breathing, 4-7-8 and twelve others. No part is shorter than four seconds. Soft bells for each part, higher to breathe in and lower to breathe out, a big bell at the end, quieter music, and no bandits. Players can choose one for their own stories
- [x] Leo: a golden system next to where everyone starts, with friendly lions, the real constellation in its sky, and a cub to look after
- [x] Youw Velkome: a hidden system with a beating heart for a sun, run by cats, with a game to win and prizes that nobody can buy
- [x] Story steps for scanning something close by, and for flying past something very fast. Players can use them in their own stories
- [x] The first ship shape to win: a small, low, curvy one
- [x] The turret and every decoration now sit properly on the curvy ship, and ship shapes come first on the Ship tab
- [x] Stories point to the ships you have to shoot down, and the scanner shows enemy ships as well as places
- [x] Stadium: a hidden system that is all about football. The planets are footballs, the stations are football boots and whistles, and two factions, Liverpool in red and Everton in blue, are at war
- [x] The Deep End: a vast ball of water with no planet under it. Ships are slower and cannot see far, whales sing, and an eel with a lamp hunts by sound
- [x] Second Glance: a hall of mirrors. Planets, stations, bandits and even the sun have reflections, and only a scan shows which are real. Pilots can see their own ship in the mirrors
- [x] The Long Second: a star that was stopped half way through blowing up. Pilots weave between still walls of fire, and about once a minute time slips and the walls move
- [x] Half Light: a machine is drinking the star, which really does get smaller and dimmer as the story goes on. The pilot decides how it ends, and the star stays that way
- [x] The Sleeper: the whole system is one animal. Its heart is the sun, the wormhole is in its throat behind two rows of teeth, its eyes follow you, and people live in its stomach. Beating stars, teeth, eyes and flesh are in the designer too
- [x] The Toy Box: wooden planets, a clockwork sun, a train set that goes round one of the planets, and a wind-up space worm. Trains are in the designer too
- [x] Welcome Home, a system built by machines for guests who never came: a sun with a switch, planets that are perfect cubes, and stations that are a different shape each time you come back
- [x] The Pieces, a planet broken into seven, with towns in the gaps and a burning core. Broken and cube planets are in the designer too
- [x] Armistice, a graveyard of dead warships, where two old fleets are still fighting. Fields of dead warships are in the designer too
- [x] Last Ember, a dead sun: black rock with no light but the ship's own, tunnels to dig into, and something still warm in the middle. Dead stars are in the designer too
- [x] Who made it, on the front screen
- [x] The Tangle: a maze of tunnels through a ball of burning plasma. The autopilot flies it slowly, and hands over the controls when bandits attack. Two wrecks full of loot inside, and a station in the middle. In the designer, this is a ball of tunnels, in plasma, rock or flesh
- [x] Hidden objects, two in every system, that never show on a map or a scan. A signal gets stronger and quicker as you get closer. They give money, goods, three new rare parts and three new decorations
- [x] Inventory: the ship, its parts and the hold, who buys what and for how much, and an autopilot that flies there through any number of wormholes
- [x] The fuller the hold, the likelier bandits are to knock out the warp drive: 10% when empty, 95% when full
- [x] Escort duels against computer pilots: hire and train companions, challenge other pilots, retreat to a wormhole, ten minutes of banishment for the loser, First Light as a safe zone, and a league table
- [x] A safe bubble round every wormhole, to stop camping. No weapons can be fired inside, and it works like a shield
- [x] Bandits in empty space: a 30% chance of meeting them on each trip, in twos or threes, and a 10% chance that they knock out your warp drive for 20 seconds
- [x] Licences: AGPL for the code, CC BY 4.0 for systems and stories, and a rule for contributions that keeps paid versions possible
- [x] Flight: engines, thrusters, warp, and cutting the engine to coast and turn on a pursuer
- [x] Lasers, torpedoes, raiders, and a key that swings you round to the next enemy
- [x] Scanner and hidden places
- [x] Sound
- [x] Wormhole travel between systems
- [x] Autopilot
- [x] Plasma clouds and debris fields
- [x] Mining, and a tractor beam for wreckage
- [x] Stations: trading, ship parts, paint and equipment
- [x] Cloak, EMP, battleship shields, slingshot, turret and mines
- [x] Bigger planets and suns, and suns that burn
- [x] Dyson spheres
- [x] Stations you fly into, and raider cargo ships to disarm and loot
- [x] Robot rings, friendly and hostile
- [x] Full screen, and the mouse kept inside the game
- [x] Comets to ride and mine
- [x] Solar system map, with autopilot to any place on it
- [x] Galaxy map: choose a discovered system and any wormhole leads to it
- [x] Black holes that bend your path, and the light around them
- [x] Giant derelict ships to fly inside and loot
- [x] Ancient gates that need a key from another system, and a third system behind the first of them
- [x] Solar storms that knock out shields unless you shelter behind something big
- [x] An enemy station the size of a small moon, with a trench, a shaft and a core to blow up
- [x] A softer picture on slower computers, so the game stays smooth
- [x] A space station the size of a city, with an avenue to fly down and traffic in its lanes
- [x] Ancient ruins: a temple and a seated giant that open when all their standing stones are awake
- [x] A giant bird that guards its nest, dives at anyone who comes close, and can be dodged or driven off
- [x] A giant blind worm that hunts by the sound of your engine, swallows ships, and has to be shot from the inside
- [x] Planets you can enter: fall through the air in flames, fly low over land and sea, fight, dock at a town, and crash if you cut the engine
- [x] Factions with patrols, rivals and an opinion of you: better prices and help from friends, fines from enemies
- [x] Stories in the system files: people to talk to at stations, multiple-choice conversations, and steps to fly to, fetch, fight for and talk through
- [x] Story rewards: ship parts that are never sold, and decorations
- [x] AI-written dialogue for each system, saved as files, and a tool that has Claude write a new theme, small talk and story
- [x] Ten ready-made solar systems, each with its own people, factions and story
- [x] A designer page for making solar systems, planets, people and stories, with test flights
- [x] Sending in systems and planets from the designer, approval that locks them, and taking them down again
- [x] A community folder for pull requests, checked by GitHub, and systems loaded from other people's repositories
- [x] Everything GitHub Pages needs to host the game for free
- [x] Solid trees and rock pillars on planets
- [x] Pause button and key
- [x] Quicker buttons and lists when the mouse is free, and no more missed clicks on the map
- [x] Themed solar systems: ice, fire, clouds, forest, Buddhist, Maya and Roman, each with its own stations, ships, skies and buildings. Three of them are new systems, which makes thirteen
- [x] Every faction has a home system, and its ships visit other systems as enemies, neutrals or friends
- [x] Themes for the other six systems: First Light (frontier), Lantern Reach (harbour), The Hush (ancient Egypt), The Narrows (neon), The Menagerie (safari) and Evensong (Gothic)
- [x] Every story and conversation rewritten in direct, simple, natural English, and the dialogue tool told to write the same way
- [x] Changing how factions get on: carry peace offers, spread rumours, finish stories, and be careful who you shoot
