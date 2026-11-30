import React from "react";
import type { StockQuote } from "../types.js";

interface WhatsAppNotificationsProps {
  stocks?: StockQuote[];
}

export const WhatsAppNotifications: React.FC<WhatsAppNotificationsProps> = () => (
  <section
    id="whatsapp-notifications-section"
    className="flex flex-col gap-3 border-t border-slate-200 py-5"
    aria-labelledby="telegram-notifications-title"
  >
    <div className="flex flex-wrap items-center gap-3">
      <h2 id="telegram-notifications-title" className="text-base font-semibold text-slate-900">
        Telegram 通知
      </h2>
      <span className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700">暂时停用</span>
    </div>
    <p className="text-sm text-slate-700">安全管理员认证尚未配置，Telegram 通知设置与测试发送暂时停用。</p>
    <p className="text-sm text-slate-600">当前页面不会读取、保存或发送通知凭证，也不会显示测试成功状态。</p>
  </section>
);
