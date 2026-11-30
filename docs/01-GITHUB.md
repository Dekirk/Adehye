# 1. Put the code on GitHub with CMD

Nothing has been committed or uploaded for you. Run these yourself.

## One-time setup

1. Create an account at github.com and turn on two-factor authentication.
2. Install Git from git-scm.com if `git --version` does not work.
3. On GitHub choose **New repository**. Name it `adehye-delivery`, choose **Private**, and leave README, .gitignore and licence **unticked**. Copy the HTTPS address.
4. Press Windows+R, type `cmd`, Enter. Then, changing the path, name, email and address to yours:

```cmd
cd /d C:\path\to\adehye-delivery
git config --global user.name "Your Name"
git config --global user.email "the-email-on-your-github@example.com"
npm ci
npm run check
git init -b main
git add .
git status
```

5. **Stop and read the list.** You must not see `.env`, `node_modules`, `data`, `data-staging` or `.vercel`. They are in `.gitignore`; if one appears, do not continue.

```cmd
git commit -m "First version"
git remote add origin https://github.com/YOUR-USERNAME/adehye-delivery.git
git push -u origin main
```

A browser window opens to sign in the first time. If `remote origin already exists` appears, use `git remote set-url origin <address>` instead.

## Every change after that

Work on a branch, so a mistake never reaches customers:

```cmd
git checkout main
git pull
git checkout -b short-name-for-change
```

Make the change, then:

```cmd
npm run check
git add .
git status
git commit -m "What changed, in one line"
git push -u origin short-name-for-change
```

GitHub prints a link. Open it, create the pull request, wait for the green **check**, open the Vercel preview link, test it, then **Merge**. Merging to `main` publishes it. Then:

```cmd
git checkout main
git pull
```

## When something goes wrong

| Situation | Command |
|---|---|
| Undo edits to one file you have not committed | `git checkout -- path\to\file` |
| See what you changed | `git diff` |
| Undo a commit already on main | `git revert COMMIT_ID` then `git push` |
| Live site broken | Vercel > Deployments > previous one > **Instant Rollback**, then fix calmly |
| You pushed a secret | Deleting it is not enough. Replace the key at Paystack, Supabase or Google **immediately** |

Avoid `git push --force` and `git reset --hard`: they destroy work.

Protect `main`: GitHub > Settings > Branches > add a rule for `main` requiring a pull request and the `check` status (availability for private repositories depends on your GitHub plan).
