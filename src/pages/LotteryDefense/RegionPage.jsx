import React from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import SectionLink from '../../components/common/SectionLink';
import { getVersionConfig } from '../../data/versions';

export default function RegionPage() {
  const { versionId } = useParams();
  const versionConfig = getVersionConfig(versionId);

  if (!versionConfig) {
    return <Navigate to="/" replace />;
  }

  return (
    <section className="page-section">
      <div className="breadcrumb-row">
        <Link to="/">Versions</Link>
        <span>/</span>
        <span>{versionConfig.label}</span>
      </div>

      <div className="section-heading-row">
        <div>
          <h2>{versionConfig.name}</h2>
          <p>Choose a tool for this region.</p>
        </div>
      </div>

      <div className="link-grid">
        <SectionLink
          to={`/${versionConfig.id}/calculator`}
          title="Calculator"
          description={
            versionConfig.status === 'working'
              ? 'Build an army and compare its DPS with a wave.'
              : 'The KR calculator is coming soon.'
          }
        />
        <SectionLink
          to={`/${versionConfig.id}/guides`}
          title="Guides"
          description={
            versionConfig.status === 'working'
              ? 'Read the EUNA game notes.'
              : 'KR guides are coming soon.'
          }
        />
      </div>
    </section>
  );
}
