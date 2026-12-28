// The Prisma client needs the CLI only to be generated, and the API has it as a development
// dependency. As an optional peer it would bring 300 MB of tools into the API image.
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === '@prisma/client') {
        delete pkg.peerDependencies.prisma;
        delete pkg.peerDependenciesMeta.prisma;
      }
      return pkg;
    },
  },
};
