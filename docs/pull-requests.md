[Full House](../README.md) / Pull requests

# Use it on pull requests

The rehearsal also runs as a GitHub Action, without a server or an account. It builds the database as it is on the main
branch, rehearses the new migration under traffic, and comments with the result. A new push updates the same comment.

```mermaid
flowchart LR
    PR([Pull request]) --> NEW{Adds a .sql<br/>migration?}
    NEW -- no --> SKIP["Nothing to test.<br/>🟡 Warns if other files<br/>were added"] --> PASS
    NEW -- yes --> BUILD[Build the database<br/>of the main branch] --> RUN[Run the new migration<br/>under traffic]
    RUN --> OK["🟢 Nobody notices<br/>🟡 Slower, without a lock"] --> PASS([Check passes])
    RUN --> BAD["🔴 Blocks users<br/>🔴 Breaks the app<br/>🟡 Does not go through"] --> FAIL([Check fails])
    classDef good fill:#0b6b5e,stroke:#0b6b5e,color:#ffffff
    classDef bad fill:#b3341c,stroke:#b3341c,color:#ffffff
    class PASS good
    class FAIL bad
```

[![The comment on a pull request: 736 of 1,220 requests waited half a second or longer](images/comment.png)](https://github.com/ayushYadav1107/full-house/pull/5)

That is a real run. See it on [the pull request](https://github.com/ayushYadav1107/full-house/pull/5), which stays open as a demo.

## Which pull requests it works on

Any pull request that adds a migration for **PostgreSQL** as a plain **`.sql` file**, in a repository that has this action.

| Your project | Works? | |
| --- | :---: | --- |
| Flyway, Prisma, Drizzle, golang-migrate | ✅ | Set `migrations` to their folder. Files that undo a migration are skipped |
| goose, dbmate | ✅ | Both keep up and down in one file. Only the part that goes up is run |
| Plain numbered `.sql` files | ✅ | They run in the order of the numbers in their names |
| A pull request without a new migration | ✅ | Nothing to rehearse, so the check passes. Changes to old files are ignored |
| Migrations in code, such as Django | ❌ | The check only reads `.sql` files. It passes, but warns in a comment that **nothing was tested**. Let your tool write the SQL of every migration to a file |
| Another database, such as MySQL | ❌ | The change runs on PostgreSQL 18, which does not understand its SQL |
| Extensions that PostgreSQL does not come with, such as `vector` | ❌ | The change does not go through. Included ones such as `pgcrypto` work |

I checked this with a small sample project for every tool, database and extension named here.

## Set it up

**1.** Add `.github/workflows/rehearse.yml` to your project, with the path to your own migrations:

```yaml
on:
  pull_request:
    paths: ['db/migrations/**']
permissions:
  contents: read
  pull-requests: write
jobs:
  rehearse:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 2
      - uses: ayushYadav1107/full-house@main
        with:
          migrations: db/migrations
```

**2.** Add a folder called `rehearsal` with these files. There is a complete example in [`example`](../example).

| File | What it holds |
| --- | --- |
| `seed.sql` | Fills the tables. `:rows` is the number of rows, 1,000,000 unless you set `rows` in the workflow |
| `requests.sql` | What your app normally asks the database. `:id` becomes a random number from 1 to `:rows` |
| `slow.sql` | Optional: a slow query, such as a report, that is already running when the migration starts |

**3.** Merge both into your main branch. From then on, every pull request that adds a migration is rehearsed.

## Good to know

- [`action.yml`](../action.yml) lists the other settings.
- Each migration runs in its own transaction, unless the file uses `CONCURRENTLY`, `COMMIT` or `VACUUM`, or asks for no
  transaction the way goose and dbmate do.
- Your three files are read from the main branch, because that is what is running while the migration is made.
- On pull requests from forks, GitHub does not allow a comment. The result is on the summary page of the run instead.
- Every run builds the action from source first, which adds some time.

---

Next: [How it works](how-it-works.md)
