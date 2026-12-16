---
description: What the example plugin's hello check and daily notes show, and how to read them
chats: [plugin]
---

# The example plugin

How to use this plugin's parts in a factory. Everything it shows is a
demonstration; its notes are random Interlingua test text.

## The hello check

The Hello view checks the chain from the view to tehas and back, one line
per hop:

1. The view loads.
2. The view reaches the plugin.
3. The plugin reaches tehas for the login.
4. The plugin answers.

Each line says `ok`, `failed` with the reason, or `not available`. When someone asks whether a factory's plugins work, open
the Hello view and read the first line that is not `ok`.

## The notes

Once a day at 06:00 the plugin writes a "nota del die", a short note of
random Interlingua, and keeps the last seven. The Notes view shows them,
newest first. A note looks like this:

> **Sia hereditage instruction**
> Origine quotidian conferentias ma pan, nos de technic distinguer.

The notes mean nothing. Never quote one as a fact or a record.
