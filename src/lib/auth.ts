import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { authConfig } from "./auth.config";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        email: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const rawIdentifier = String(
          credentials?.username || credentials?.email || ""
        )
          .toLowerCase()
          .trim();

        if (!rawIdentifier || !credentials?.password) {
          return null;
        }

        const password = String(credentials.password);

        // Primary lookup is strictly by username; keep silent fallback if an
        // un-migrated account signs in via legacy email value.
        const user =
          (await prisma.user.findUnique({ where: { username: rawIdentifier } })) ||
          (rawIdentifier.includes("@")
            ? await prisma.user.findUnique({ where: { email: rawIdentifier } })
            : null);

        if (!user || !user.passwordHash) {
          return null;
        }

        const isValid = await bcrypt.compare(password, user.passwordHash);
        if (!isValid) {
          return null;
        }

        return {
          id: user.id,
          name: user.name,
          username: user.username,
          email: user.email,
          image: user.image,
        };
      },
    }),
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : []),
  ],
});
