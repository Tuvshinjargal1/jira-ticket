import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // MOP-ийн Word загварыг runtime-д fs-ээр уншдаг тул deploy bundle-д оруулна
  outputFileTracingIncludes: {
    "/api/mop": ["./templates/mop-pos.docx"],
  },
};

export default nextConfig;
