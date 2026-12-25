import { createRef } from 'react'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { BrandMark, Button, Card, Field, Notice, PageHeading, StatusLabel, TabNav } from '.'
import { routes } from '../routes'

describe('Button', () => {
  it('does not submit a form unless asked to', () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault())
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
        <Button>Cancel</Button>
        <Button type="submit" variant="primary">
          Save
        </Button>
      </form>,
    )
    screen.getByRole('button', { name: 'Cancel' }).click()
    expect(onSubmit).not.toHaveBeenCalled()
    screen.getByRole('button', { name: 'Save' }).click()
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('hands its <button> to a ref, so a screen can focus it', () => {
    const ref = createRef<HTMLButtonElement>()
    render(<Button ref={ref}>Upload</Button>)
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Upload' }))
  })
})

describe('Field', () => {
  it('labels its control', () => {
    render(<Field label="Email">{(control) => <input type="email" {...control} />}</Field>)
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email')
  })

  it('ties the hint and the error to the control and marks it invalid', () => {
    render(
      <Field label="Dose" hint="A number, such as 500" error="Enter a number." required>
        {(control) => <input {...control} />}
      </Field>,
    )
    const input = screen.getByLabelText(/Dose/)
    expect(input).toBeRequired()
    expect(input).toBeInvalid()
    expect(input).toHaveAccessibleDescription('A number, such as 500 Enter a number.')
  })

  it('leaves a valid control unmarked', () => {
    render(<Field label="Note">{(control) => <textarea {...control} />}</Field>)
    const textarea = screen.getByLabelText('Note')
    expect(textarea).not.toHaveAttribute('aria-invalid')
    expect(textarea).not.toHaveAttribute('aria-describedby')
  })

  it('keeps a hidden label as the control\'s name', () => {
    render(
      <Field label="Email" required labelHidden>
        {(control) => <input type="email" placeholder="Email" {...control} />}
      </Field>,
    )
    const input = screen.getByLabelText(/Email/)
    expect(input).toHaveAccessibleName('Email (required)')
    expect(screen.getByText('Email').closest('label')).toHaveClass('visually-hidden')
  })

  it('gives each field its own id', () => {
    render(
      <>
        <Field label="First">{(control) => <input {...control} />}</Field>
        <Field label="Second">{(control) => <input {...control} />}</Field>
      </>,
    )
    expect(screen.getByLabelText('First').id).not.toBe(screen.getByLabelText('Second').id)
  })
})

describe('Notice', () => {
  it('announces an error at once and anything else politely', () => {
    render(
      <>
        <Notice tone="error">The AI service did not respond.</Notice>
        <Notice tone="warn">This summary is out of date.</Notice>
      </>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('The AI service did not respond.')
    expect(screen.getByRole('status')).toHaveTextContent('This summary is out of date.')
  })

  it('has no role of its own inside a status region that announces it', () => {
    render(
      <div role="status">
        <Notice tone="warn" live={false}>1 document could not be read.</Notice>
      </div>,
    )
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByText('1 document could not be read.')).not.toHaveAttribute('role')
  })
})

describe('BrandMark', () => {
  it('is hidden from screen readers, and two copies keep their own gradients', () => {
    const { container } = render(
      <>
        <BrandMark className="one" />
        <BrandMark />
      </>,
    )
    const marks = container.querySelectorAll('svg.brand-mark')
    expect(marks).toHaveLength(2)
    expect(marks[0]).toHaveClass('one')
    const ids = [...marks].map((mark) => {
      expect(mark).toHaveAttribute('aria-hidden', 'true')
      const id = mark.querySelector('linearGradient')?.id ?? ''
      expect(mark.querySelector('.brand-mark__ring')).toHaveAttribute('stroke', `url(#${id})`)
      return id
    })
    expect(ids[0]).not.toBe(ids[1])
  })
})

describe('Card', () => {
  it('is a region named by its title', () => {
    render(<Card title="Extracted facts">…</Card>)
    expect(screen.getByRole('region', { name: 'Extracted facts' })).toBeInTheDocument()
  })
})

describe('PageHeading', () => {
  it('renders the one heading and sets the tab title', () => {
    render(<PageHeading title="Daniel Reyes" subtitle="SYN-00412" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Daniel Reyes' })).toBeInTheDocument()
    expect(document.title).toBe('Daniel Reyes – CareLoop')
  })
})

describe('TabNav', () => {
  it('marks the current tab', () => {
    const tabs = [
      { to: '/patients/1/documents', label: 'Documents' },
      { to: '/patients/1/facts', label: 'Facts', badge: <StatusLabel tone="caution">4 pending</StatusLabel> },
    ]
    const router = createMemoryRouter(
      [{ path: '*', element: <TabNav label="Patient" tabs={tabs} /> }],
      { initialEntries: ['/patients/1/facts'] },
    )
    render(<RouterProvider router={router} />)
    expect(screen.getByRole('navigation', { name: 'Patient' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Facts 4 pending' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('link', { name: 'Documents' })).not.toHaveAttribute('aria-current')
  })
})

describe('Layout', () => {
  it('starts with a skip link to the main content', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ status: 'ok' }))))
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />)
    const skip = screen.getAllByRole('link')[0]
    expect(skip).toHaveTextContent('Skip to main content')
    expect(skip).toHaveAttribute('href', '#main')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main')
  })
})
