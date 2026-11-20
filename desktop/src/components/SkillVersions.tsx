import { useEffect, useState } from 'react';
import type { ResultsByMethod } from '../../../shared/desktop-api';
import { errorText, request } from '../api';
import { Disclosure } from './ui';
export function SkillVersions({ id, version }: { id: string; version: number }) {
  const [rows, setRows] = useState<ResultsByMethod['skill.versions']>([]);
  const [error, setError] = useState('');
  useEffect(() => { let alive=true; void request('skill.versions', {skill_id:id}).then(value => {if (alive) setRows(value);}).catch(reason => {if (alive) setError(errorText(reason));}); return () => {alive=false;}; }, [id, version]);
  return <Disclosure summary="完整内容版本">{error && <p className="error" role="alert">{error}</p>}<p className="quiet">仅保留可恢复版本，不补造旧内容。</p>{rows.map(row => <Disclosure key={row.version} summary={`v${row.version} · ${row.source}`}><pre>{row.content}</pre></Disclosure>)}</Disclosure>;
}
