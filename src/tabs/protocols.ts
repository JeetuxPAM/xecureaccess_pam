import { Database, Leaf, Monitor, Server, SquareTerminal, type LucideIcon } from 'lucide-react';

export interface ClientDef {
  id: string;
  name: string;
  description: string;
  /** Typical install location, used to prefill the configure dialog. */
  defaultPath?: string;
}

export interface ProtocolDef {
  id: string;
  name: string;
  fullName: string;
  icon: LucideIcon;
  clients: ClientDef[];
}

export const PROTOCOLS: ProtocolDef[] = [
  {
    id: 'rdp',
    name: 'RDP',
    fullName: 'Remote Desktop Protocol',
    icon: Monitor,
    clients: [
      { id: 'mstsc', name: 'MSTSC', description: 'Microsoft Terminal Services Client - Built-in Windows Remote Desktop client', defaultPath: 'C:\\Windows\\System32\\mstsc.exe' },
      { id: 'remenia', name: 'Remenia', description: 'Remenia Remote Desktop client with advanced features and customization options' },
    ],
  },
  {
    id: 'ssh',
    name: 'SSH',
    fullName: 'Secure Shell',
    icon: SquareTerminal,
    clients: [
      { id: 'putty', name: 'PuTTY', description: 'Free SSH and Telnet client for Windows', defaultPath: 'C:\\Program Files\\PuTTY\\putty.exe' },
      { id: 'openssh', name: 'OpenSSH', description: 'OpenSSH client bundled with Windows', defaultPath: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' },
    ],
  },
  {
    id: 'postgres',
    name: 'Postgres',
    fullName: 'PostgreSQL',
    icon: Database,
    clients: [
      { id: 'pgadmin', name: 'pgAdmin', description: 'Open-source administration and development platform for PostgreSQL' },
      { id: 'dbeaver', name: 'DBeaver', description: 'Universal database tool for developers and administrators' },
    ],
  },
  {
    id: 'oracle',
    name: 'Oracle',
    fullName: 'Oracle Database',
    icon: Server,
    clients: [{ id: 'sqldeveloper', name: 'SQL Developer', description: 'Oracle SQL Developer IDE for Oracle Database' }],
  },
  {
    id: 'mssql',
    name: 'MSSQL',
    fullName: 'Microsoft SQL Server',
    icon: Database,
    clients: [{ id: 'ssms', name: 'SSMS', description: 'SQL Server Management Studio' }],
  },
  {
    id: 'mysql',
    name: 'MySQL',
    fullName: 'MySQL',
    icon: Database,
    clients: [{ id: 'workbench', name: 'MySQL Workbench', description: 'Visual tool for MySQL database architects and developers' }],
  },
  {
    id: 'mongodb',
    name: 'MongoDB',
    fullName: 'MongoDB',
    icon: Leaf,
    clients: [{ id: 'compass', name: 'MongoDB Compass', description: 'The GUI for MongoDB' }],
  },
];
