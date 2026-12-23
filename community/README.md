# Systems and planets made by players

Everything in this folder was made by people who play Uniting Space. Once something here is approved, it is in the game for everyone.

## Send something in

1. Make it in the designer: choose "Design a solar system" on the title screen, and fly round it with Test flight.
2. Press "Send it in" for a system, or "Send in this planet" in the form of a planet. If anything is missing, it says what.
3. Follow the steps there. They copy your file and open GitHub at the right place to paste it. GitHub makes a copy of this repository for you and turns your file into a pull request.

You can also make the pull request by hand. A system goes in `systems/its-id.json` and a planet in `planets/its-name.json`. Leave `approved.json` alone. Checks run on every pull request and say what does not fit; run them yourself with `npm run community`.

Only send in what you made yourself. You stay its author, and it is released under [CC BY 4.0](../LICENSE-CONTENT.md): anyone may use it if they credit you, including in versions of this game that show adverts or cost money. Your GitHub name will be public, along with the name you gave as the author.

## What happens then

Somebody reads it, flies round it, and decides which wormhole it is joined to. From then on it is locked: nobody can change it, not even you, so that pilots always find what was approved.

## Take it down, or change it

You can take down what is yours. Run this, and make a pull request of the result:

```bash
npm run community -- take-down systems/my-system
```

To change something, take it down first, then send in the new one. It goes through approval again. Pilots who were in a system that is gone wake up in First Light with their ship and money. Copies that people already have stay under the same licence.

## For whoever approves

Merge the pull request once its checks pass; that alone puts nothing in the game. Then approve it, with the GitHub name of whoever sent it in and the wormholes to join:

```bash
npm run community -- approve systems/my-system --owner their-name --link my-system/way-in=first-light/spare-door
```

Commit `approved.json`. Eight wormholes in the ready-made systems lead nowhere yet and are meant for this, and any wormhole of an approved system that leads nowhere will do as well. A planet needs no link: it turns up in the designer for everyone to use.

`approved.json` holds a fingerprint of each approved file. If a file changes, the checks fail. Pull requests from other people also fail if they touch the approvals in any way other than taking down what is theirs.

Read the words before you approve them. The checks make sure that a system works, not that it is kind.
