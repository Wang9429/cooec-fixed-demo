"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 工程项目管理独立页已退出。旧地址安全返回综合总览。 */
export default function RetiredEngineeringProjectsPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/overview");
  }, [router]);
  return <p className="p-6 text-[13px] text-textsub">工程项目管理独立页面已退出，正在返回综合总览…</p>;
}
