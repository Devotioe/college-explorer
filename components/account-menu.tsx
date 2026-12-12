"use client";

import { ClipboardList, LogIn, LogOut, PawPrint, UploadCloud, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { mascotIconPath, type NccuStudyProfile } from "../lib/nccu-study-profile";
import { ACCOUNT_MENU_ITEMS, accountInitials, type ProfileTab } from "../lib/profile-records";
import type { Account } from "./auth-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";

const menuIcons: Record<ProfileTab, ReactNode> = {
  account: <UserRound size={16} aria-hidden="true" />,
  transcripts: <UploadCloud size={16} aria-hidden="true" />,
  mascot: <PawPrint size={16} aria-hidden="true" />,
  records: <ClipboardList size={16} aria-hidden="true" />,
};

// The avatar at the top right. Signed in: a menu with the profile sections and logout. Signed out:
// the login / register entry (the caller opens the existing auth dialog).
export function AccountMenu({ account, mascot, onLogin, onLogout }: {
  account: Account | null;
  mascot?: NccuStudyProfile["departmentMascot"] | null;
  onLogin: () => void;
  onLogout: () => void;
}) {
  if (!account) {
    return <button type="button" className="account-login-button" onClick={onLogin}><LogIn size={16} aria-hidden="true" /><span>登入 / 註冊</span></button>;
  }
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" className="account-trigger" aria-label={"帳號選單：" + account.displayName}>
        <span className="account-avatar">
          {mascot ? <img src={mascotIconPath(mascot.symbol)} alt="" width={20} height={20} /> : <span className="account-initials">{accountInitials(account.displayName, account.email)}</span>}
        </span>
        <span className="hidden max-w-28 truncate xl:block">{account.displayName}</span>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-56" aria-label="帳號選單">
      <DropdownMenuLabel className="font-normal">
        <span className="block truncate text-sm font-bold">{account.displayName}</span>
        <span className="block truncate text-xs text-muted-foreground">{account.email}</span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      {ACCOUNT_MENU_ITEMS.map(({ id, label, href }) => <DropdownMenuItem key={id} asChild>
        <a href={href}>{menuIcons[id]}{label}</a>
      </DropdownMenuItem>)}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onLogout}><LogOut size={16} aria-hidden="true" />登出</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
