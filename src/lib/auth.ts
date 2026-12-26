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
        const trimmedIdentifier = String(
          credentials?.username || credentials?.email || ""
        ).trim();
        const lowerIdentifier = trimmedIdentifier.toLowerCase();

        if (!lowerIdentifier || !credentials?.password) {
          return null;
        }

        const password = String(credentials.password);

        // Primary lookup matches username preserving mixed case (case-insensitive);
        // keep silent fallback if an un-migrated account signs in via legacy email value.
        let user = await prisma.user.findUnique({ where: { username: trimmedIdentifier } });
        if (!user) {
          const matches = await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "User" WHERE LOWER("username") = ${lowerIdentifier} LIMIT 1
          `;
          if (matches[0]?.id) {
            user = await prisma.user.findUnique({ where: { id: matches[0].id } });
          }
        }
        if (!user && lowerIdentifier.includes("@")) {
          user = await prisma.user.findUnique({ where: { email: lowerIdentifier } });
        }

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
