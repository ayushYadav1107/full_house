<div align="center">

# Full House

**Tests run in an empty house. Rehearse your database change in front of a full one.**

[![CI](https://github.com/ayushYadav1107/full-house/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ayushYadav1107/full-house/actions/workflows/ci.yml)
![Java 21](https://img.shields.io/badge/Java-21-0b6b5e)
![Spring Boot 4](https://img.shields.io/badge/Spring_Boot-4-0b6b5e)
![React 19](https://img.shields.io/badge/React-19-0b6b5e)
![TypeScript](https://img.shields.io/badge/TypeScript-7-0b6b5e)
![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-0b6b5e)

**[Watch it online](https://ayushyadav1107.github.io/full-house/)** ·
**[Try your own SQL](https://ayushyadav1107.github.io/full-house/#new)** ·
**[Click through how it works](https://ayushyadav1107.github.io/full-house/#how-it-works)**

[![The home page replaying a real rehearsal: 722 requests stuck behind one line of SQL](frontend/public/preview.png)](https://ayushyadav1107.github.io/full-house/)

</div>

A database change can pass every test and still take a website down, because test databases are tiny and nobody is using
them. Full House runs your change on a throwaway PostgreSQL with a million rows while requests keep arriving. Then it shows
how many of them got stuck, for how long, and why.

## The idea

![The same change twice. In an empty house nobody waits and every test passes. In a full one, 722 of 1,214 requests are stuck](docs/images/full-house.svg)

Adding a column takes milliseconds. But it needs the table to itself, so if a slow report is reading, the change waits, and
every new request queues up behind it. In this run, that took 4 seconds. The same change with a time limit held up nobody.
It did not go through, though, and has to be tried again. <a id="when-a-change-has-to-wait"></a>[Here is how](docs/locks.md#when-a-change-has-to-wait).

**It happens in real projects.** I rehearsed 15 upgrades of [Umami](https://github.com/umami-software/umami) and
[Mattermost](https://github.com/mattermost/mattermost) with their own SQL. 9 of them made people wait or broke the version that
was still running. The worst one locked its largest table for 70 seconds, and for 113 seconds when I repeated it.
[See all 15](https://ayushyadav1107.github.io/full-house/#upgrades).

## Three ways to use it

| | On the website | On your computer | On pull requests |
| --- | --- | --- | --- |
| **Good for** | A first look | Trying a change before you commit it | Catching every risky change of a team |
| **You need** | Nothing | Docker, Java 21, Node 26 | A repository on GitHub |
| **The numbers are** | A forecast | Measured | Measured |
| **Safer version** | Written by fixed rules | Written by an AI model, then rehearsed | Advice in the comment |
| **Start here** | [Try your own SQL](https://ayushyadav1107.github.io/full-house/#new) | [Getting started](docs/getting-started.md) | [Pull requests](docs/pull-requests.md) |

## Start it

With Docker running, in the folder of this project:

```sh
docker compose up -d --wait
cd backend
./gradlew bootRun
```

In Windows PowerShell, the last line is `.\gradlew.bat bootRun`. Then, in a second terminal:

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and pick an example. [Getting started](docs/getting-started.md) has the details.

## How it works

[![Architecture: pull requests and the app hand a change to the rehearsal engine, which runs it on a throwaway PostgreSQL under traffic. The website makes a forecast inside the browser instead](docs/images/architecture.svg)](https://ayushyadav1107.github.io/full-house/#how-it-works)

**[Click through it, step by step](https://ayushyadav1107.github.io/full-house/#how-it-works)**, or read on:

| Guide | What is in it |
| --- | --- |
| [Getting started](docs/getting-started.md) | Start it, stop it, and set up an AI model if you want one |
| [Pull requests](docs/pull-requests.md) | Check every migration on GitHub, and which projects that works for |
| [How it works](docs/how-it-works.md) | The six steps of a rehearsal, the verdict, and the choices behind it |
| [Who has to wait](docs/locks.md) | What each change locks, and a loop that never holds anyone up |
| [Safer versions](docs/safer-versions.md) | How a dangerous change is rewritten, and how the new version has to prove itself |
| [The forecast](docs/forecast.md) | How the website predicts a rehearsal without a server |
| [Real upgrades](findings/README.md) | What happened in the 15 upgrades, and how to repeat them |
| [Working on the code](docs/development.md) | Folders, tests and workflows |
