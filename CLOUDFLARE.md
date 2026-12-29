# Put this site on Cloudflare

This uses Cloudflare Workers, which is free for a site like this. The settings are in `wrangler.jsonc`.

1. Push this project to GitHub.
2. In Cloudflare, open **Workers & Pages > Create application** and import the repository. Stay on Workers, and don't follow the link to Pages.
3. Set these, and leave the rest alone:
   - Project name: `stitches`
   - Build command: leave it empty
4. Press **Deploy**. The site goes up at `stitches.<your-account>.workers.dev`, and every push to `main` updates it.

## Use your own domain

When your domain is on Cloudflare, open `wrangler.jsonc`. Write the domain in both spots, delete the `//` in front of `"routes"` and `"base_path"`, and push. The site moves to `yourdomain/stitches/`.

The domain needs a home page project connected to it first, or the address won't open.

The desktop app is separate. See `desktop/README.md`.
