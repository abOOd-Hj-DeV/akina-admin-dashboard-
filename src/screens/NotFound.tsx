import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { homeFor } from '../auth/permissions'

export default function NotFound() {
  const navigate = useNavigate()
  const { role } = useAuth()
  const homePath = role ? `/${homeFor(role)}` : '/login'

  function goBack() {
    if (window.history.length > 1) {
      navigate(-1)
    } else {
      navigate(homePath)
    }
  }

  return (
    <div
      dir="rtl"
      lang="ar"
      style={{
        minHeight: '100svh',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#f7f7f7',
        backgroundImage:
          'radial-gradient(640px 360px at 85% 8%, rgba(23,117,128,0.09), transparent 70%), radial-gradient(560px 320px at 12% 92%, rgba(29,145,158,0.07), transparent 70%)',
        color: '#1d2c2d',
        fontFamily: "'IBM Plex Sans Arabic', 'Tajawal', Tahoma, Arial, sans-serif",
      }}
    >
      <header
        style={{
          width: '100%',
          maxWidth: 960,
          margin: '0 auto',
          padding: '24px clamp(20px, 4vw, 32px) 0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Link
          to={homePath}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            textDecoration: 'none',
            color: '#1d2c2d',
          }}
        >
          <img
            src="/favicon.svg"
            alt="سكينة"
            width={40}
            height={40}
            style={{
              borderRadius: 11,
              display: 'block',
              boxShadow: '0 4px 12px rgba(23,117,128,0.16)',
            }}
          />
          <span style={{ fontSize: '1.15rem', fontWeight: 700 }}>سكينة — لوحة الإدارة</span>
        </Link>
      </header>

      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '32px clamp(20px, 4vw, 32px)',
        }}
      >
        <section
          aria-labelledby="nf-title"
          style={{
            width: '100%',
            maxWidth: 560,
            background: '#ffffff',
            border: '1px solid #e5e7e7',
            borderRadius: 24,
            padding: 'clamp(32px, 6vw, 48px) clamp(24px, 5vw, 44px)',
            textAlign: 'center',
            boxShadow: '0 18px 48px rgba(29,44,45,0.06)',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              background: '#e6f0f1',
              color: '#177580',
              fontSize: '0.85rem',
              fontWeight: 600,
              padding: '6px 14px',
              borderRadius: 999,
              marginBottom: 18,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: '#177580',
              }}
            />
            <span>خطأ 404 · الصفحة غير موجودة</span>
          </div>

          <p
            aria-hidden="true"
            style={{
              margin: 0,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 'clamp(4.25rem, 12vw, 6.25rem)',
              fontWeight: 800,
              lineHeight: 1,
              letterSpacing: '-0.04em',
              background: 'linear-gradient(135deg, #177580 0%, #1d919e 100%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            404
          </p>

          <h1
            id="nf-title"
            style={{
              margin: '18px 0 12px',
              fontSize: 'clamp(1.35rem, 3.2vw, 1.75rem)',
              fontWeight: 700,
              lineHeight: 1.35,
              color: '#1d2c2d',
            }}
          >
            الصفحة التي تبحث عنها غير موجودة
          </h1>

          <p
            style={{
              margin: '0 auto 28px',
              maxWidth: '44ch',
              fontSize: '1rem',
              lineHeight: 1.75,
              color: '#576767',
            }}
          >
            ربما نُقل الرابط أو لم يعد متاحاً. يمكنك العودة إلى لوحة الإدارة لمتابعة عملك.
          </p>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
            }}
          >
            <Link
              to={homePath}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 46,
                padding: '0 24px',
                borderRadius: 999,
                background: '#177580',
                color: '#ffffff',
                fontSize: '0.95rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              العودة إلى الرئيسية
            </Link>
            <button
              type="button"
              onClick={goBack}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 46,
                padding: '0 24px',
                borderRadius: 999,
                background: '#ffffff',
                color: '#1d2c2d',
                border: '1px solid #e5e7e7',
                font: 'inherit',
                fontSize: '0.95rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              الصفحة السابقة
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}
